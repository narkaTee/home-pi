import { createSignal, onSettled } from "solid-js";
import { api, message, type ProfileCapabilities } from "../../api";
import {
	connectSessions,
	isImageMimeType,
	type Message,
	type PiEvent,
	type SessionEvent,
	type SessionSummary,
	type SessionTarget,
	type TurnImage,
} from "../../session-client";

export interface ToolActivity {
	id: string;
	name: string;
	args?: unknown;
	output?: unknown;
	status: "running" | "completed" | "failed";
}
export type ConversationOperationStatus =
	| "turnInProgress"
	| "turnStopped"
	| "retrying"
	| "compacting"
	| "generatingImage";

interface PendingSubmission {
	id: symbol;
	kind: "chat" | "image-generation";
	message: Message;
}

interface Snapshot extends SessionSummary {
	kind?: "image-generation";
	imageInput?: boolean;
	messages: Message[];
}

// Keep the draft within the session socket's image limits.
const maxImages = 8;
const maxImageBytes = 10 * 1024 * 1024;

function encodeImage(file: File): Promise<TurnImage> {
	const mimeType = file.type;
	if (!isImageMimeType(mimeType))
		return Promise.reject(new Error(`Unsupported image format: ${mimeType}`));
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		const failure = () => reject(new Error(`Could not read ${file.name}.`));
		reader.onerror = failure;
		reader.onabort = failure;
		reader.onload = () => {
			const result = reader.result;
			if (typeof result !== "string") return failure();
			resolve({
				mimeType,
				data: result.slice(result.indexOf(",") + 1),
			});
		};
		reader.readAsDataURL(file);
	});
}

export function createConversationState() {
	const [profile, setProfile] = createSignal("default");
	const [session, setSession] = createSignal<string>();
	const [sessionKind, setSessionKind] = createSignal<
		"chat" | NonNullable<Snapshot["kind"]>
	>();
	const [sessions, setSessions] = createSignal<SessionSummary[]>([]);
	const [messages, setMessages] = createSignal<Message[]>([]);
	const [pendingSubmission, setPendingSubmission] =
		createSignal<PendingSubmission>();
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
	const readOnly = () => sessionKind() === "image-generation";
	const [capabilities, setCapabilities] = createSignal<ProfileCapabilities>();
	const [capabilityError, setCapabilityError] = createSignal("");
	const [sessionImageInput, setSessionImageInput] = createSignal(false);
	const chatEnabled = () => {
		const selected = capabilities();
		return selected?.status === "ready" && selected.capabilities.chat;
	};
	const imageEnabled = () => {
		const selected = capabilities();
		return selected?.status === "ready" && selected.capabilities.generateImage;
	};
	const imageInput = () => {
		const selected = capabilities();
		return (
			selected?.status === "ready" &&
			(selected.capabilities.generateImage
				? selected.capabilities.imageInput
				: session()
					? sessionImageInput()
					: selected.capabilities.imageInput)
		);
	};
	const [operationStatus, setOperationStatus] =
		createSignal<ConversationOperationStatus>();
	const [error, setError] = createSignal("");
	let profileId = "default";
	let sessionId: string | undefined;
	let client: ReturnType<typeof connectSessions> | undefined;
	let retry: ReturnType<typeof setTimeout> | undefined;
	let disposed = false;
	let locked = false;
	let aborting = false;
	let generation = 0;

	function select(id?: string, kind?: Snapshot["kind"], keepDraft = false) {
		if (!keepDraft) {
			setPendingSubmission(undefined);
			if (sessionId !== id) setImages([]);
		}
		sessionId = id;
		setSession(id);
		setSessionKind(id === undefined ? undefined : (kind ?? "chat"));
		setMessages([]);
		setPartial(undefined);
		setTools({});
		setEvents([]);
		setBusy(false);
		setSessionImageInput(false);
		setOperationStatus(undefined);
	}
	async function watch(socket: NonNullable<typeof client>) {
		const snapshot = await socket.request<{ sessions: SessionSummary[] }>({
			op: "watch",
			profileId,
		});
		if (client === socket) setSessions(snapshot.sessions);
	}
	async function attach(
		socket: NonNullable<typeof client>,
		id: string,
		keepDraft = false,
	) {
		const snapshot = await socket.request<Snapshot>({
			op: "attach",
			profileId,
			sessionId: id,
		});
		if (client !== socket) return;
		select(id, snapshot.kind, keepDraft);
		setSessionImageInput(snapshot.imageInput === true);
		setMessages(snapshot.messages);
		setBusy(snapshot.busy);
		if (snapshot.busy) setOperationStatus("turnInProgress");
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
				setOperationStatus("turnInProgress");
			}
		}
		if (frame.type === "turn_finished") {
			if (pendingSubmission()?.kind === "chat") setPendingSubmission(undefined);
			const outcome = frame.event as
				| { status?: string; error?: string }
				| undefined;
			setPartial(undefined);
			setOperationStatus(
				outcome?.status === "aborted" ? "turnStopped" : undefined,
			);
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
			if (completed.role === "user" && pendingSubmission()?.kind === "chat")
				setPendingSubmission(undefined);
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
		if (event.type === "auto_retry_start") setOperationStatus("retrying");
		if (event.type === "compaction_start") setOperationStatus("compacting");
		if (event.type === "auto_retry_end" || event.type === "compaction_end")
			setOperationStatus("turnInProgress");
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
				setPendingSubmission(undefined);
				setPartial(undefined);
				setTools({});
				setOperationStatus(undefined);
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
	async function loadCapabilities(id: string, signal: AbortSignal) {
		setCapabilities(undefined);
		setCapabilityError("");
		try {
			const info = await api<ProfileCapabilities>(
				`api/profiles/${encodeURIComponent(id)}/capabilities`,
				{ signal },
			);
			if (!signal.aborted && profileId === id) setCapabilities(info);
		} catch (error) {
			if (!signal.aborted && profileId === id)
				setCapabilityError(message(error));
		}
	}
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
			if (!disposed && (attempt === generation || !client)) {
				const code = message(err);
				const errors: Record<string, string> = {
					CHAT_MODEL_REQUIRED:
						"This profile uses an image generation model, not a chat model.",
					MODEL_UNAVAILABLE: "The configured profile model is unavailable.",
					MODEL_AMBIGUOUS:
						"The configured model matches both chat and image generation.",
					IMAGE_MODEL_UNAVAILABLE: "The configured image model is unavailable.",
					IMAGE_GENERATION_FAILED: "Pi could not generate an image.",
					IMAGE_OUTPUT_TOO_LARGE: "The generated image exceeds the size limit.",
				};
				setError(Object.hasOwn(errors, code) ? errors[code] : code);
			}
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
			if (sessionId)
				await socket.request({ op: "detach", profileId, sessionId });
			await socket.request({ op: "unwatch", profileId });
			profileId = id;
			setCapabilities(undefined);
			setCapabilityError("");
			setImages([]);
			setDraft("");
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
				await socket.request({ op: "detach", profileId, sessionId });
				select();
			}
			await attach(socket, id);
			setDraft("");
		});
	}
	function startDraft() {
		const id = sessionId;
		if ((!chatEnabled() && !imageEnabled()) || !id) return;
		return perform(async (socket) => {
			await socket.request({ op: "detach", profileId, sessionId: id });
			select();
			setDraft("");
		});
	}
	function addImages(files: File[]) {
		if (
			!files.length ||
			locked ||
			!imageInput() ||
			(imageEnabled() ? !!sessionId : readOnly())
		)
			return;
		const next = [...images(), ...files];
		if (files.some((file) => !isImageMimeType(file.type) || !file.size)) {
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
	function previewSubmission(kind: PendingSubmission["kind"], text: string) {
		const pending: PendingSubmission = {
			id: Symbol(),
			kind,
			message: { role: "user", content: text },
		};
		setPendingSubmission(pending);
		return pending;
	}
	function clearSubmission(pending: PendingSubmission) {
		setPendingSubmission((current) =>
			current?.id === pending.id ? undefined : current,
		);
	}
	async function submissionFields(
		text: string,
		files: File[],
		pending?: PendingSubmission,
	) {
		if (!files.length) return { text };
		const images = await Promise.all(files.map(encodeImage));
		if (pending) {
			const content: Message["content"] = [
				{ type: "text", text },
				...images.map((image) => ({ ...image, type: "image" })),
			];
			setPendingSubmission((current) =>
				current?.id === pending.id
					? { ...pending, message: { role: "user", content } }
					: current,
			);
		}
		return { text, images };
	}
	function generateImage() {
		const text = draft();
		if (!imageEnabled() || sessionId || !text.trim()) return;
		const files = images();
		return perform(async (socket) => {
			const pending = previewSubmission("image-generation", text);
			setOperationStatus("generatingImage");
			try {
				const result = await socket.request<{ sessionId: string }>({
					op: "generate_image",
					profileId,
					...(await submissionFields(text, files, pending)),
				});
				setDraft((value) => (value === text ? "" : value));
				setImages([]);
				await attach(socket, result.sessionId);
			} catch (err) {
				if (message(err) === "IMAGE_INPUT_UNSUPPORTED")
					throw new Error("This image model does not accept reference images.");
				throw err;
			} finally {
				clearSubmission(pending);
				if (client === socket) setOperationStatus(undefined);
			}
		});
	}
	function send() {
		const text = draft();
		if (!chatEnabled() || busy() || readOnly() || !text.trim()) return;
		const files = images();
		return perform(async (socket) => {
			let id = sessionId;
			const pending = id ? undefined : previewSubmission("chat", text);
			try {
				const fields = await submissionFields(text, files, pending);
				if (!id) {
					const target = await socket.request<SessionTarget>({
						op: "create",
						profileId,
					});
					id = target.sessionId;
					await attach(socket, id, true);
				}
				await socket.request({
					op: "turn",
					profileId,
					sessionId: id,
					...fields,
				});
			} catch (err) {
				if (pending) clearSubmission(pending);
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
			await client.request({ op: "abort", profileId, sessionId });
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
			await socket.request({ op: "delete", profileId, sessionId: id });
		});
	}
	return {
		profile,
		session,
		sessionKind,
		sessions,
		messages,
		pendingSubmission,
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
		capabilities,
		capabilityError,
		loadCapabilities,
		chatEnabled,
		imageEnabled,
		imageInput,
		startDraft,
		generateImage,
		operationStatus,
		error,
		changeProfile,
		open,
		send,
		abort,
		remove,
	};
}
