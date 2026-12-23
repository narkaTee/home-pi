import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "../App";
import type { ProfileCapabilities } from "../api";
import { type Message, sessionUrl, type TurnImage } from "../session-client";

test("keeps the ingress prefix in the WebSocket URL", () => {
	expect(
		sessionUrl("https://ha.example/api/hassio_ingress/token/#/settings").href,
	).toBe("wss://ha.example/api/hassio_ingress/token/api/sessions/ws");
});

const profiles = [
	{ id: "default", name: "Default" },
	{ id: "test", name: "Test profile" },
];
let calls: Array<{ path: string; init?: RequestInit }>;
const profileCapabilities = new Map<string, ProfileCapabilities>();
const chatCapabilities = {
	status: "ready",
	capabilities: { chat: true, imageInput: true, generateImage: false },
} as const;
function reply(value: unknown, status = 200, headers?: Record<string, string>) {
	return new Response(JSON.stringify(value), {
		status,
		headers: { "Content-Type": "application/json", ...headers },
	});
}
interface Command {
	id: string;
	op: string;
	profileId: string;
	sessionId?: string;
	text?: string;
	images?: TurnImage[];
}
const sockets: MockSocket[] = [];
class MockSocket extends EventTarget {
	static OPEN = 1;
	readyState = 0;
	commands: Command[] = [];
	history = new Map<string, Message[]>();
	imageSessions = new Set<string>();
	turnError?: string;
	constructor() {
		super();
		sockets.push(this);
		queueMicrotask(() => {
			if (this.readyState === 0) {
				this.readyState = 1;
				this.dispatchEvent(new Event("open"));
			}
		});
	}
	frame(payload: object) {
		this.dispatchEvent(
			new MessageEvent("message", { data: JSON.stringify(payload) }),
		);
	}
	event(
		type: string,
		profileId: string,
		sessionId: string,
		event?: unknown,
		busy?: boolean,
	) {
		this.frame({ kind: "event", type, profileId, sessionId, event, busy });
	}
	send(text: string) {
		const command = JSON.parse(text) as Command;
		const { id, op, profileId, sessionId } = command;
		this.commands.push(command);
		queueMicrotask(() => {
			if (this.readyState !== 1) return;
			let result: unknown;
			if (op === "watch") result = { profileId, sessions: [] };
			if (op === "turn" && this.turnError) {
				this.frame({ kind: "response", id, ok: false, error: this.turnError });
				return;
			}
			if (op === "attach")
				result = {
					profileId,
					sessionId,
					busy: false,
					imageInput: true,
					kind: this.imageSessions.has(sessionId ?? "")
						? "image-generation"
						: undefined,
					messages: this.history.get(sessionId ?? "") ?? [
						{ role: "user", content: "Saved history" },
					],
				};
			if (op === "generate_image") {
				const image = {
					type: "image",
					mimeType: "image/png",
					data: "YXBwbGU=",
				};
				this.imageSessions.add("generated-id");
				this.history.set("generated-id", [
					{ role: "user", content: command.text },
					{ role: "Image result", content: [image] },
				]);
				result = { sessionId: "generated-id", image, model: "test-image" };
				this.event("session_created", profileId, "generated-id");
			}
			if (op === "create") {
				result = { profileId, sessionId: "new-id" };
				this.event("session_created", profileId, "new-id");
			}
			this.frame({ kind: "response", id, ok: true, result });
		});
	}
	close() {
		if (this.readyState === 3) return;
		this.readyState = 3;
		this.dispatchEvent(new Event("close"));
	}
}
beforeEach(() => {
	window.location.hash = "#/";
	sockets.length = 0;
	vi.stubGlobal("WebSocket", MockSocket);
	vi.stubGlobal("scrollTo", vi.fn());
	calls = [];
	profileCapabilities.clear();
	vi.stubGlobal(
		"fetch",
		vi.fn(async (path: string, init?: RequestInit) => {
			calls.push({ path, init });
			if (path === "api/editor") return reply({ enabled: true });
			if (path === "api/profiles") return reply(profiles);
			const match = /^api\/profiles\/([^/]+)\/capabilities$/.exec(path);
			if (match)
				return reply(profileCapabilities.get(match[1]) ?? chatCapabilities);
			if (path === "api/files/shared-settings.json")
				return reply({ defaultModel: "global" });
			if (path === "api/files/models.json") return reply({ providers: {} });
			if (path.endsWith("/packages")) return reply([]);
			if (path.endsWith("/packages/install")) {
				const { source } = JSON.parse(String(init?.body));
				return reply({
					packages: [
						{
							source: "npm:profile-package",
							scope: "profile",
							filtered: false,
							installed: true,
						},
						{ source, scope: "workspace", filtered: false, installed: true },
					],
				});
			}
			if (path.endsWith("/settings"))
				return reply({ defaultTools: [], unknown: "keep" }, 200, {
					ETag: '"initial"',
				});

			return reply({ error: "missing" }, 404);
		}),
	);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

test("watches sessions and renders partial responses and tool activity", async () => {
	render(() => <App />);
	await screen.findByText("No sessions");
	await screen.findByRole("link", { name: "Settings" });
	const selector = screen.getByLabelText("Profile");
	fireEvent.change(selector, { target: { value: "test" } });
	const socket = sockets[0];
	await waitFor(() =>
		expect(socket.commands).toContainEqual(
			expect.objectContaining({ op: "watch", profileId: "test" }),
		),
	);
	await waitFor(() => expect(selector).toBeEnabled());
	socket.event("session_created", "test", "external-id");
	fireEvent.click(await screen.findByRole("button", { name: "external-id" }));
	const prompt = await screen.findByLabelText("Prompt");
	expect(await screen.findByText("Saved history")).toBeInTheDocument();
	fireEvent.input(prompt, { target: { value: "Hi" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Send" }));
	await waitFor(() =>
		expect(socket.commands).toContainEqual(
			expect.objectContaining({
				op: "turn",
				profileId: "test",
				sessionId: "external-id",
				text: "Hi",
			}),
		),
	);
	const assistant = (text: string) => ({
		role: "assistant",
		content: [{ type: "text", text }],
	});
	socket.event("session_updated", "test", "external-id", undefined, true);
	socket.event("session_event", "test", "external-id", {
		type: "message_update",
		message: assistant("Partial"),
	});
	expect(await screen.findByText("Partial")).toBeInTheDocument();
	socket.event("session_event", "test", "external-id", {
		type: "tool_execution_start",
		toolCallId: "t1",
		toolName: "lookup",
	});
	expect(await screen.findByText("lookup (running)")).toBeInTheDocument();
	socket.event("session_event", "test", "external-id", {
		type: "tool_execution_end",
		toolCallId: "t1",
		result: { ok: true },
	});
	expect(await screen.findByText("lookup (completed)")).toBeInTheDocument();
	socket.event("session_event", "test", "external-id", {
		type: "message_end",
		message: assistant("Complete"),
	});
	expect(await screen.findByText("Complete")).toBeInTheDocument();
	expect(screen.queryByText("Partial")).not.toBeInTheDocument();
});

async function openComposer() {
	render(() => <App />);
	const create = await screen.findByRole("button", { name: "New session" });
	await waitFor(() => expect(create).toBeEnabled());
	fireEvent.click(create);
	const prompt = await screen.findByLabelText("Prompt");
	await waitFor(() =>
		expect(screen.getByRole("button", { name: "Attach images" })).toBeEnabled(),
	);
	return {
		prompt,
		picker: screen.getByLabelText("Choose images"),
		socket: sockets[0],
	};
}

function mockPreviewUrls() {
	const createObjectURL = vi.fn((file: File) => `blob:${file.name}`);
	const revokeObjectURL = vi.fn();
	vi.stubGlobal(
		"URL",
		class extends URL {
			static createObjectURL = createObjectURL;
			static revokeObjectURL = revokeObjectURL;
		},
	);
	return revokeObjectURL;
}

function pickImages(picker: HTMLElement, ...files: File[]) {
	fireEvent.change(picker, { target: { files } });
}

test("attaches images and shows thumbnails for live and reopened messages", async () => {
	const revoke = mockPreviewUrls();
	const { prompt, picker, socket } = await openComposer();
	const click = vi.spyOn(picker, "click");
	fireEvent.click(screen.getByRole("button", { name: "Attach images" }));
	expect(click).toHaveBeenCalledOnce();
	pickImages(
		picker,
		new File(["apple"], "apple.png", { type: "image/png" }),
		new File(["banana"], "banana.jpg", { type: "image/jpeg" }),
	);
	expect(await screen.findByRole("img", { name: "apple.png" })).toHaveAttribute(
		"src",
		"blob:apple.png",
	);
	expect(screen.getByRole("img", { name: "banana.jpg" })).toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "Remove banana.jpg" }));
	await waitFor(() =>
		expect(
			screen.queryByRole("img", { name: "banana.jpg" }),
		).not.toBeInTheDocument(),
	);
	expect(revoke).toHaveBeenCalledWith("blob:banana.jpg");

	fireEvent.input(prompt, { target: { value: "What fruit is this?" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Send" }));
	const image = { mimeType: "image/png", data: "YXBwbGU=" };
	await waitFor(() =>
		expect(socket.commands).toContainEqual(
			expect.objectContaining({
				op: "turn",
				text: "What fruit is this?",
				images: [image],
			}),
		),
	);
	await waitFor(() =>
		expect(
			screen.queryByRole("img", { name: "apple.png" }),
		).not.toBeInTheDocument(),
	);
	expect(revoke).toHaveBeenCalledWith("blob:apple.png");
	expect(prompt).toHaveValue("");

	const user = {
		role: "user",
		content: [
			{ type: "text", text: "What fruit is this?" },
			{ type: "image", ...image },
		],
	};
	socket.history.set("new-id", [user]);
	socket.event("session_event", "default", "new-id", {
		type: "message_end",
		message: user,
	});
	const transcript = within(screen.getByRole("region", { name: "Transcript" }));
	expect(
		await transcript.findByRole("img", { name: "Attachment" }),
	).toHaveAttribute("src", "data:image/png;base64,YXBwbGU=");
	socket.event("session_created", "default", "other");
	fireEvent.click(await screen.findByRole("button", { name: "other" }));
	await screen.findByText("Saved history");
	await waitFor(() =>
		expect(screen.getByRole("button", { name: "new-id" })).toBeEnabled(),
	);
	fireEvent.click(screen.getByRole("button", { name: "new-id" }));
	expect(
		await screen.findByRole("img", { name: "Attachment" }),
	).toBeInTheDocument();
});

test("uses the image composer and opens the generated history without a chat session", async () => {
	mockPreviewUrls();
	profileCapabilities.set("test", {
		status: "ready",
		capabilities: { chat: false, generateImage: true, imageInput: true },
	});
	render(() => <App />);
	await screen.findByRole("button", { name: "New session" });
	fireEvent.change(screen.getByLabelText("Profile"), {
		target: { value: "test" },
	});
	const instructions = await screen.findByLabelText("Image instructions");
	await waitFor(() =>
		expect(screen.getByRole("button", { name: "Attach images" })).toBeEnabled(),
	);
	expect(
		screen.queryByRole("button", { name: "New session" }),
	).not.toBeInTheDocument();
	pickImages(
		screen.getByLabelText("Choose images"),
		new File(["apple"], "apple.png", { type: "image/png" }),
	);
	await screen.findByRole("img", { name: "apple.png" });
	fireEvent.input(instructions, { target: { value: "Draw an apple" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Generate image" }));
	expect(
		await screen.findByRole("img", { name: "Attachment" }),
	).toBeInTheDocument();
	expect(screen.queryByLabelText("Image instructions")).not.toBeInTheDocument();
	const commands = sockets[0].commands;
	expect(
		commands.filter(({ op }) =>
			["create", "turn", "generate_image"].includes(op),
		),
	).toEqual([
		{
			id: expect.any(String),
			op: "generate_image",
			profileId: "test",
			text: "Draw an apple",
			images: [{ mimeType: "image/png", data: "YXBwbGU=" }],
		},
	]);
	expect(commands).toContainEqual(
		expect.objectContaining({
			op: "attach",
			profileId: "test",
			sessionId: "generated-id",
		}),
	);
	const next = screen.getByRole("button", { name: "New image" });
	await waitFor(() => expect(next).toBeEnabled());
	fireEvent.click(next);
	expect(await screen.findByLabelText("Image instructions")).toHaveValue("");
});

test("does not offer reference images for a text-only image model", async () => {
	profileCapabilities.set("default", {
		status: "ready",
		capabilities: { chat: false, generateImage: true, imageInput: false },
	});
	render(() => <App />);
	await screen.findByLabelText("Image instructions");
	expect(
		screen.queryByRole("button", { name: "Attach images" }),
	).not.toBeInTheDocument();
});

test("does not offer a composer for an ambiguous model", async () => {
	profileCapabilities.set("default", { status: "ambiguous" });
	render(() => <App />);
	await screen.findByText(
		"The configured model matches both chat and image generation.",
	);
	expect(
		screen.queryByRole("button", { name: "New session" }),
	).not.toBeInTheDocument();
	expect(screen.queryByLabelText("Image instructions")).not.toBeInTheDocument();
});

test("shows image task history without a composer", async () => {
	const { socket } = await openComposer();
	socket.imageSessions.add("image-task-id");
	socket.history.set("image-task-id", [
		{ role: "user", content: "Draw fruit" },
		{
			role: "Image result",
			content: [{ type: "image", mimeType: "image/png", data: "YXBwbGU=" }],
		},
	]);
	socket.event("session_created", "default", "image-task-id");
	fireEvent.click(await screen.findByRole("button", { name: "image-task-id" }));
	expect(
		await screen.findByText("Image task history is view only."),
	).toBeInTheDocument();
	expect(
		await screen.findByRole("img", { name: "Attachment" }),
	).toBeInTheDocument();
	expect(screen.queryByLabelText("Prompt")).not.toBeInTheDocument();
	expect(
		screen.queryByRole("button", { name: "Send" }),
	).not.toBeInTheDocument();
	expect(
		screen.getByRole("button", { name: "Delete session" }),
	).toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "new-id" }));
	expect(await screen.findByLabelText("Prompt")).toBeInTheDocument();
});

test("rejects invalid files and retains attachments when the model rejects images", async () => {
	mockPreviewUrls();
	const { prompt, picker, socket } = await openComposer();
	pickImages(
		picker,
		new File(["PDF"], "document.pdf", { type: "application/pdf" }),
	);
	expect(await screen.findByRole("alert")).toHaveTextContent(
		"JPEG, PNG, GIF, or WebP",
	);
	expect(
		screen.queryByRole("img", { name: "document.pdf" }),
	).not.toBeInTheDocument();
	pickImages(picker, new File(["apple"], "apple.png", { type: "image/png" }));
	await screen.findByRole("img", { name: "apple.png" });
	socket.turnError = "IMAGE_INPUT_UNSUPPORTED";
	fireEvent.input(prompt, { target: { value: "Describe it" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Send" }));
	expect(await screen.findByRole("alert")).toHaveTextContent(
		"model does not support image input",
	);
	expect(screen.getByRole("img", { name: "apple.png" })).toBeInTheDocument();
	expect(prompt).toHaveValue("Describe it");
});

test("selects the first app profile when there is no default profile", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn(async (path: string) => {
			if (path === "api/editor") return reply({ enabled: true });
			if (path === "api/profiles")
				return reply([
					{ id: "conversation", name: "Conversation" },
					{ id: "ai-task", name: "AI Task" },
				]);
			return reply({}, 404);
		}),
	);
	render(() => <App />);
	await waitFor(() =>
		expect(screen.getByLabelText("Profile")).toHaveValue("conversation"),
	);
	await waitFor(() =>
		expect(sockets[0].commands).toContainEqual(
			expect.objectContaining({ op: "watch", profileId: "conversation" }),
		),
	);
});

test("reconnects and reloads the selected session without replaying a turn", async () => {
	render(() => <App />);
	const button = await screen.findByRole("button", { name: "New session" });
	await waitFor(() => expect(button).toBeEnabled());
	fireEvent.click(button);
	const prompt = await screen.findByLabelText("Prompt");
	fireEvent.input(prompt, { target: { value: "Hi" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Send" }));
	await waitFor(() =>
		expect(sockets[0].commands.some((command) => command.op === "turn")).toBe(
			true,
		),
	);
	sockets[0].close();
	await screen.findByText("Disconnected. Reconnecting…");
	await waitFor(
		() =>
			expect(sockets[1]?.commands.map((command) => command.op)).toEqual([
				"watch",
				"attach",
			]),
		{ timeout: 3000 },
	);
	expect(sockets[1].commands[1].sessionId).toBe("new-id");
});

test("opens settings directly from its hash route", async () => {
	window.location.hash = "#/settings";
	render(() => <App />);
	expect(await screen.findByLabelText("Name")).toHaveValue("Default");
	expect(window.location.hash).toBe("#/settings");
});

test("marks only the current hash route in the navigation", async () => {
	render(() => <App />);
	const nav = within(screen.getByRole("navigation", { name: "Pages" }));
	const conversation = nav.getByRole("link", { name: "Conversation" });
	const settings = await nav.findByRole("link", { name: "Settings" });
	expect(nav.getByRole("link", { current: "page" })).toBe(conversation);

	fireEvent.click(settings);
	await screen.findByLabelText("Name");
	expect(nav.getByRole("link", { current: "page" })).toBe(settings);

	fireEvent.click(conversation);
	await screen.findByLabelText("Profile");
	expect(nav.getByRole("link", { current: "page" })).toBe(conversation);
});

test("keeps the selected session and draft across routes on one connection", async () => {
	render(() => <App />);
	const button = await screen.findByRole("button", { name: "New session" });
	await waitFor(() => expect(button).toBeEnabled());
	fireEvent.click(button);
	const prompt = await screen.findByLabelText("Prompt");
	fireEvent.input(prompt, { target: { value: "Draft" } });
	flush();
	fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
	await screen.findByLabelText("Name");
	fireEvent.click(screen.getByRole("link", { name: "Conversation" }));
	expect(await screen.findByLabelText("Prompt")).toHaveValue("Draft");
	expect(sockets).toHaveLength(1);
});

test("retains unsaved profile edits when switching is cancelled", async () => {
	render(() => <App />);
	fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
	flush();
	const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
	fireEvent.input(name, { target: { value: "Unsaved" } });
	flush();
	const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
	fireEvent.click(screen.getByRole("button", { name: "Test profile" }));
	flush();
	expect(confirm).toHaveBeenCalled();
	expect(name.value).toBe("Unsaved");
	expect(
		calls.filter((item) => item.path === "api/profiles/test/settings"),
	).toHaveLength(0);
});

test("route navigation guards unsaved settings", async () => {
	render(() => <App />);
	const link = await screen.findByRole("link", { name: "Settings" });
	expect(link).toHaveAttribute("href", "#/settings");
	fireEvent.click(link);
	const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
	expect(window.location.hash).toBe("#/settings");
	fireEvent.input(name, { target: { value: "Unsaved" } });
	flush();
	const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
	fireEvent.click(screen.getByRole("link", { name: "Conversation" }));
	flush();
	await waitFor(() => expect(confirm).toHaveBeenCalled());
	expect(window.location.hash).toBe("#/settings");
	expect(name.value).toBe("Unsaved");
	confirm.mockReturnValue(true);
	fireEvent.click(screen.getByRole("link", { name: "Conversation" }));
	await screen.findByLabelText("Profile");
	expect(window.location.hash).toBe("#/");
});

test("saves the complete profile settings without dropping unknown fields", async () => {
	render(() => <App />);
	fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
	fireEvent.click(await screen.findByRole("button", { name: "JSON" }));
	const settings = await screen.findByLabelText("Pi settings.json");
	fireEvent.input(settings, {
		target: {
			value: '{"defaultTools":[],"unknown":"keep","retry":{"enabled":false}}',
		},
	});
	flush();
	const form = settings.closest("form");
	if (!form) throw new Error("Profile form missing");
	fireEvent.submit(form);
	await screen.findByText("Saved. Changes apply to new sessions.");
	const call = calls.find(
		(item) =>
			item.path === "api/profiles/default/settings" &&
			item.init?.method === "PUT",
	);
	expect(JSON.parse(String(call?.init?.body))).toEqual({
		defaultTools: [],
		unknown: "keep",
		retry: { enabled: false },
	});
});

test("form and JSON edit the same draft without dropping other settings", async () => {
	window.location.hash = "#/settings";
	render(() => <App />);
	expect(await screen.findByLabelText("Default provider")).toHaveValue("");
	fireEvent.click(screen.getByRole("button", { name: "JSON" }));
	fireEvent.input(await screen.findByLabelText("Pi settings.json"), {
		target: {
			value:
				'{"defaultTools":[],"unknown":"keep","defaultThinkingLevel":"high","retry":{"enabled":true,"maxRetries":4,"futureOption":"keep"}}',
		},
	});
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Form" }));
	const thinking = await screen.findByLabelText("Default thinking level");
	const retry = screen.getByLabelText("Retry");
	expect(thinking).toHaveValue("high");
	expect(retry).toHaveValue("true");
	fireEvent.change(thinking, { target: { value: "low" } });
	flush();
	fireEvent.change(retry, { target: { value: "false" } });
	flush();
	fireEvent.input(screen.getByLabelText("Default provider"), {
		target: { value: "custom" },
	});
	flush();
	fireEvent.input(screen.getByLabelText("Default model"), {
		target: { value: "model-id" },
	});
	flush();
	fireEvent.click(screen.getByRole("button", { name: "JSON" }));
	const settings = (await screen.findByLabelText(
		"Pi settings.json",
	)) as HTMLTextAreaElement;
	const expected = {
		defaultTools: [],
		unknown: "keep",
		defaultProvider: "custom",
		defaultModel: "model-id",
		defaultThinkingLevel: "low",
		retry: { enabled: false, maxRetries: 4, futureOption: "keep" },
	};
	expect(JSON.parse(settings.value)).toEqual(expected);
	fireEvent.click(screen.getByRole("button", { name: "Form" }));
	const editor = within(screen.getByRole("form", { name: "Profile editor" }));
	fireEvent.click(editor.getByRole("button", { name: "Save" }));
	await screen.findByText("Saved. Changes apply to new sessions.");
	const writes = calls.filter((item) => item.init?.method === "PUT");
	expect(writes).toHaveLength(1);
	expect(writes[0].path).toBe("api/profiles/default/settings");
	expect(JSON.parse(String(writes[0].init?.body))).toEqual(expected);
});

test("keeps invalid JSON until it is fixed and can unset overrides without clearing siblings", async () => {
	window.location.hash = "#/settings";
	render(() => <App />);
	fireEvent.click(await screen.findByRole("button", { name: "JSON" }));
	const settings = await screen.findByLabelText("Pi settings.json");
	fireEvent.input(settings, { target: { value: '{"retry":' } });
	flush();
	expect(screen.getByRole("button", { name: "Form" })).toBeDisabled();
	const editor = within(screen.getByRole("form", { name: "Profile editor" }));
	expect(editor.getByRole("button", { name: "Save" })).toBeDisabled();
	expect(settings).toHaveValue('{"retry":');
	expect(settings).toHaveAccessibleDescription(/Fix the JSON/);
	fireEvent.input(settings, { target: { value: "[]" } });
	flush();
	expect(settings).toHaveAccessibleDescription(
		/Settings must be a JSON object/,
	);
	fireEvent.input(settings, {
		target: {
			value:
				'{"defaultModel":"local","retry":{"enabled":false,"maxRetries":2}}',
		},
	});
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Form" }));
	const retry = await screen.findByLabelText("Retry");
	expect(retry).toHaveValue("false");
	fireEvent.change(retry, { target: { value: "" } });
	flush();
	fireEvent.input(screen.getByLabelText("Default model"), {
		target: { value: "" },
	});
	flush();
	fireEvent.click(screen.getByRole("button", { name: "JSON" }));
	const updated = (await screen.findByLabelText(
		"Pi settings.json",
	)) as HTMLTextAreaElement;
	expect(JSON.parse(updated.value)).toEqual({ retry: { maxRetries: 2 } });
});

test("switching editor modes does not mark a profile dirty", async () => {
	window.location.hash = "#/settings";
	render(() => <App />);
	const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
	fireEvent.click(await screen.findByRole("button", { name: "JSON" }));
	await screen.findByLabelText("Pi settings.json");
	fireEvent.click(screen.getByRole("button", { name: "Form" }));
	await screen.findByLabelText("Retry");
	fireEvent.click(screen.getByRole("button", { name: "JSON" }));
	await screen.findByLabelText("Pi settings.json");
	fireEvent.click(screen.getByRole("button", { name: "Test profile" }));
	await waitFor(() =>
		expect(screen.getByLabelText("Name")).toHaveValue("Test profile"),
	);
	expect(screen.getByRole("button", { name: "Form" })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	expect(confirm).not.toHaveBeenCalled();
});

test("workspace package install preserves the profile JSON draft and revision", async () => {
	window.location.hash = "#/settings";
	render(() => <App />);
	vi.spyOn(window, "confirm").mockReturnValue(true);
	fireEvent.click(await screen.findByRole("button", { name: "JSON" }));
	const json = (await screen.findByLabelText(
		"Pi settings.json",
	)) as HTMLTextAreaElement;
	const draft = json.value.replace('"keep"', '"edited"');
	fireEvent.input(json, { target: { value: draft } });
	const source = screen.getByLabelText("Package source");
	fireEvent.input(source, { target: { value: "npm:@example/package" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Install package" }));
	await screen.findByText("npm:@example/package");
	const call = calls.find(({ path }) => path.endsWith("/packages/install"));
	expect(JSON.parse(String(call?.init?.body))).toEqual({
		source: "npm:@example/package",
	});
	expect(new Headers(call?.init?.headers).has("If-Match")).toBe(false);
	expect(json.value).toBe(draft);
	expect(screen.queryByLabelText("Install scope")).not.toBeInTheDocument();
	expect(
		screen.getByRole("button", {
			name: "Remove npm:@example/package (workspace)",
		}),
	).toBeEnabled();
	expect(
		screen.getByRole("button", {
			name: "Update npm:profile-package (profile)",
		}),
	).toBeEnabled();
	expect(
		screen.queryByRole("button", {
			name: "Remove npm:profile-package (profile)",
		}),
	).not.toBeInTheDocument();
	const editor = within(screen.getByRole("form", { name: "Profile editor" }));
	fireEvent.click(editor.getByRole("button", { name: "Save" }));
	await screen.findByText("Saved. Changes apply to new sessions.");
	const save = calls.find(({ init }) => init?.method === "PUT");
	expect(new Headers(save?.init?.headers).get("If-Match")).toBe('"initial"');
});

test("shared settings load automatically and protect unsaved changes", async () => {
	render(() => <App />);
	fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
	await screen.findByLabelText("Name");
	const summary = screen.getByText("Shared provider configuration");
	const details = summary.closest("details");
	if (!details) throw new Error("Shared settings missing");
	details.open = true;
	fireEvent(details, new Event("toggle"));
	await waitFor(() =>
		expect(
			(screen.getByLabelText("JSON") as HTMLTextAreaElement).value,
		).toContain('"global"'),
	);
	const selector = screen.getByLabelText(
		"Configuration file",
	) as HTMLSelectElement;
	fireEvent.change(selector, { target: { value: "models.json" } });
	await waitFor(() =>
		expect(
			(screen.getByLabelText("JSON") as HTMLTextAreaElement).value,
		).toContain('"providers"'),
	);
	fireEvent.input(screen.getByLabelText("JSON"), {
		target: { value: '{"unsaved":true}' },
	});
	flush();
	vi.spyOn(window, "confirm").mockReturnValue(false);
	fireEvent.change(selector, { target: { value: "auth.json" } });
	flush();
	expect(selector.value).toBe("models.json");
	expect(screen.getByLabelText("JSON")).toHaveValue('{"unsaved":true}');
	fireEvent.click(screen.getByRole("link", { name: "Conversation" }));
	flush();
	expect(window.location.hash).toBe("#/settings");
});

test("reports missing editor access and leaves prompts available", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn(async (path: string) =>
			path === "api/editor" ? reply({ error: "Forbidden" }, 403) : reply({}),
		),
	);
	render(() => <App />);
	await screen.findByText(/Configuration is unavailable: Forbidden/);
	expect(
		screen.queryByRole("link", { name: "Settings" }),
	).not.toBeInTheDocument();
	expect(
		await screen.findByRole("heading", { name: "Conversation" }),
	).toBeInTheDocument();
});
