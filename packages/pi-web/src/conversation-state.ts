import { createSignal, onSettled } from "solid-js";
import { message } from "./api";
import {
	connectSessions,
	imageMimeTypes,
	type Message,
	type PiEvent,
	type SessionEvent,
	type SessionSummary,
	type SessionTarget,
	type TurnImage,
} from "./session-client";

interface ToolActivity {
	id: string;
	name: string;
	args?: unknown;
	output?: unknown;
	status: "running" | "completed" | "failed";
}
interface Snapshot extends SessionSummary {
	kind?: "image-generation";
	messages: Message[];
}

// Keep the draft within the session socket's image limits.
const maxImages = 8;
const maxImageBytes = 10 * 1024 * 1024;

function encodeImage(file: File): Promise<TurnImage> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		const failure = () => reject(new Error(`Could not read ${file.name}.`));
		reader.onerror = failure;
		reader.onabort = failure;
		reader.onload = () => {
			const result = reader.result;
			if (typeof result !== "string") return failure();
			resolve({
				mimeType: file.type,
				data: result.slice(result.indexOf(",") + 1),
			});
		};
		reader.readAsDataURL(file);
	});
}

export function createConversationState() {
	const [profile, setProfile] = createSignal("default");
	const [session, setSession] = createSignal<string>();
	const [sessions, setSessions] = createSignal<SessionSummary[]>([]);
	const [messages, setMessages] = createSignal<Message[]>([]);
	const [partial, setPartial] = createSignal<Message>();
	const [tools, setTools] = createSignal<Record<string, ToolActivity>>({});
	const [events, setEvents] = createSignal<SessionEvent[]>([]);
	const [draft, setDraft] = createSignal("");
	const [images, setImages] = createSignal<File[]>([]);
	const [connection, setConnection] = createSignal<
		"connecting" | "connected" | "disconnected"
	>("connecting");
	const [working, setWorking] = createSignal(false);
	const [busy, setBusy] = createSignal(false);
	const [readOnly, setReadOnly] = createSignal(false);
	const [status, setStatus] = createSignal("");
	const [error, setError] = createSignal("");
	let profileId = "default";
	let sessionId: string | undefined;
	let client: ReturnType<typeof connectSessions> | undefined;
	let retry: ReturnType<typeof setTimeout> | undefined;
	let disposed = false;
	let locked = false;
	let aborting = false;
	let generation = 0;

	function select(id?: string) {
		if (sessionId !== id) setImages([]);
		sessionId = id;
		setSession(id);
		setMessages([]);
		setPartial(undefined);
		setTools({});
		setEvents([]);
		setBusy(false);
		setReadOnly(false);
		setStatus("");
	}
	async function watch(socket: NonNullable<typeof client>) {
		const snapshot = await socket.request<{ sessions: SessionSummary[] }>(
			"watch",
			{ profileId },
		);
		if (client === socket) setSessions(snapshot.sessions);
	}
	async function attach(socket: NonNullable<typeof client>, id: string) {
		const snapshot = await socket.request<Snapshot>("attach", {
			profileId,
			sessionId: id,
		});
		if (client !== socket) return;
		select(id);
		setReadOnly(snapshot.kind === "image-generation");
		setMessages(snapshot.messages);
		setBusy(snapshot.busy);
		if (snapshot.busy) setStatus("Turn in progress");
	}
	function onEvent(frame: SessionEvent) {
		if (frame.profileId !== profileId) return;
		const id = frame.sessionId;
		if (frame.type === "profile_deleted") {
			setSessions([]);
			select();
			setError("This profile was deleted.");
			return;
		}
		if (
			id &&
			(frame.type === "session_created" || frame.type === "session_updated")
		) {
			setSessions((list) => {
				const index = list.findIndex((item) => item.sessionId === id);
				const summary = {
					...list[index],
					profileId,
					sessionId: id,
					busy: frame.busy ?? false,
				};
				return index < 0
					? [summary, ...list]
					: list.map((item, i) => (i === index ? summary : item));
			});
		}
		if (frame.type === "session_deleted") {
			setSessions((list) => list.filter((item) => item.sessionId !== id));
			if (id && id === sessionId) select();
			return;
		}
		if (!id || id !== sessionId) return;
		setEvents((list) => [...list.slice(-79), frame]);
		if (frame.type === "session_updated") {
			setBusy(!!frame.busy);
			if (frame.busy) {
				setTools({});
				setStatus("Turn in progress");
			}
		}
		if (frame.type === "turn_finished") {
			const outcome = frame.event as
				| { status?: string; error?: string }
				| undefined;
			setPartial(undefined);
			setStatus(outcome?.status === "aborted" ? "Turn stopped" : "");
			if (outcome?.status === "failed")
				setError(outcome.error || "Turn failed");
		}
		if (frame.type !== "session_event" || !frame.event) return;
		const event = frame.event as PiEvent;
		if (
			(event.type === "message_start" || event.type === "message_update") &&
			event.message?.role === "assistant"
		)
			setPartial(event.message);
		if (event.type === "message_end" && event.message) {
			const completed = event.message;
			setMessages((list) => [...list, completed]);
			if (completed.role === "assistant") setPartial(undefined);
		}
		const callId = event.toolCallId;
		if (
			callId &&
			[
				"tool_execution_start",
				"tool_execution_update",
				"tool_execution_end",
			].includes(event.type)
		) {
			setTools((current) => ({
				...current,
				[callId]: {
					id: callId,
					name: event.toolName ?? current[callId]?.name ?? "Tool",
					args: event.args ?? current[callId]?.args,
					output:
						event.result ?? event.partialResult ?? current[callId]?.output,
					status:
						event.type !== "tool_execution_end"
							? "running"
							: event.isError
								? "failed"
								: "completed",
				},
			}));
		}
		if (event.type === "auto_retry_start") setStatus("Pi is retrying…");
		if (event.type === "compaction_start") setStatus("Compacting history…");
		if (event.type === "auto_retry_end" || event.type === "compaction_end")
			setStatus("Turn in progress");
	}
	function connect() {
		const socket = connectSessions({
			open: () => {
				if (disposed || client !== socket) return;
				locked = true;
				setWorking(true);
				void (async () => {
					try {
						await watch(socket);
						if (client === socket && sessionId) await attach(socket, sessionId);
					} catch (err) {
						if (client !== socket) return;
						if (message(err) === "SESSION_LOST") select();
						setError(message(err));
					} finally {
						if (client === socket) {
							locked = false;
							setWorking(false);
							setConnection("connected");
						}
					}
				})();
			},
			event: onEvent,
			close: () => {
				if (disposed || client !== socket) return;
				client = undefined;
				generation++;
				locked = false;
				aborting = false;
				setWorking(false);
				setConnection("disconnected");
				setPartial(undefined);
				setTools({});
				setStatus("");
				if (busy())
					setError(
						"Connection lost during a turn. Check the history after reconnecting before sending again.",
					);
				retry = setTimeout(connect, 1500);
			},
		});
		client = socket;
	}
	onSettled(() => {
		connect();
		return () => {
			disposed = true;
			clearTimeout(retry);
			client?.close();
		};
	});
	async function perform(
		operation: (socket: NonNullable<typeof client>) => Promise<void>,
	) {
		if (!client || locked || connection() !== "connected") return;
		const socket = client;
		const attempt = generation;
		locked = true;
		setWorking(true);
		setError("");
		try {
			await operation(socket);
		} catch (err) {
			if (!disposed && (attempt === generation || !client))
				setError(message(err));
		} finally {
			if (attempt === generation) {
				locked = false;
				setWorking(false);
			}
		}
	}
	function changeProfile(id: string) {
		if (profileId === id) return;
		return perform(async (socket) => {
			if (sessionId) await socket.request("detach", { profileId, sessionId });
			await socket.request("unwatch", { profileId });
			profileId = id;
			setProfile(id);
			setSessions([]);
			select();
			await watch(socket);
		});
	}
	function open(id: string) {
		if (id === sessionId) return;
		return perform(async (socket) => {
			if (sessionId) {
				await socket.request("detach", { profileId, sessionId });
				select();
			}
			await attach(socket, id);
		});
	}
	function create() {
		return perform(async (socket) => {
			const target = await socket.request<SessionTarget>("create", {
				profileId,
			});
			if (sessionId) {
				await socket.request("detach", { profileId, sessionId });
				select();
			}
			await attach(socket, target.sessionId);
		});
	}
	function addImages(files: File[]) {
		if (!files.length || !sessionId || locked) return;
		const next = [...images(), ...files];
		if (
			files.some((file) => !imageMimeTypes.includes(file.type) || !file.size)
		) {
			setError("Choose nonempty JPEG, PNG, GIF, or WebP images.");
			return;
		}
		if (
			next.length > maxImages ||
			next.reduce((size, file) => size + file.size, 0) > maxImageBytes
		) {
			setError("Attach up to eight images, totaling no more than 10 MiB.");
			return;
		}
		setError("");
		setImages(next);
	}
	function removeImage(index: number) {
		if (!locked) setImages((files) => files.filter((_, i) => i !== index));
	}
	function send() {
		const id = sessionId;
		const text = draft();
		if (!id || busy() || readOnly() || !text.trim()) return;
		const files = images();
		return perform(async (socket) => {
			const fields = files.length
				? { text, images: await Promise.all(files.map(encodeImage)) }
				: { text };
			try {
				await socket.request("turn", { profileId, sessionId: id }, fields);
			} catch (err) {
				if (message(err) === "IMAGE_INPUT_UNSUPPORTED")
					throw new Error("This session's model does not support image input.");
				throw err;
			}
			setDraft((value) => (value === text ? "" : value));
			setImages([]);
		});
	}
	async function abort() {
		if (!client || !sessionId || !busy() || aborting) return;
		aborting = true;
		try {
			await client.request("abort", { profileId, sessionId });
		} catch (err) {
			if (!disposed) setError(message(err));
		} finally {
			aborting = false;
		}
	}
	function remove() {
		const id = sessionId;
		if (
			!id ||
			busy() ||
			!window.confirm("Delete this session and its history?")
		)
			return;
		return perform(async (socket) => {
			await socket.request("delete", { profileId, sessionId: id });
		});
	}
	return {
		profile,
		session,
		sessions,
		messages,
		partial,
		tools,
		events,
		draft,
		setDraft,
		images,
		addImages,
		removeImage,
		connection,
		working,
		busy,
		readOnly,
		status,
		error,
		changeProfile,
		open,
		create,
		send,
		abort,
		remove,
	};
}
