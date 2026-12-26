import { cleanup, render, waitFor } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import { mockAppApi } from "../../test-utils/app-api";
import { mockSessionSocket } from "../../test-utils/session-socket";
import { createConversationState } from "./conversation-state";

afterEach(() => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

async function setup(
	options?: Parameters<typeof mockAppApi>[0],
	fresh = false,
) {
	mockAppApi(options);
	const sockets = mockSessionSocket();
	let state!: ReturnType<typeof createConversationState>;
	render(() => {
		state = createConversationState();
		return null;
	});
	await waitFor(() => expect(state.connection()).toBe("connected"));
	await state.loadCapabilities("default", new AbortController().signal);
	flush();
	if (state.chatEnabled() && !fresh) await state.open("new-id");
	flush();
	return { state, sockets, socket: sockets[0] };
}

test("tracks partial and completed messages and tool events for the open session", async () => {
	const { state, socket } = await setup();
	const partial = { role: "assistant", content: "Partial" };
	const complete = { role: "assistant", content: "Complete" };
	const emit = (event: object) => {
		socket.event("session_event", "default", "new-id", event);
		flush();
	};
	socket.event("session_event", "default", "other", {
		type: "message_end",
		message: complete,
	});
	flush();
	expect(state.messages()).not.toContainEqual(complete);
	emit({ type: "message_update", message: partial });
	expect(state.partial()).toEqual(partial);
	emit({ type: "tool_execution_start", toolCallId: "t1", toolName: "lookup" });
	expect(state.tools().t1.status).toBe("running");
	emit({ type: "tool_execution_end", toolCallId: "t1", result: { ok: true } });
	expect(state.tools().t1).toMatchObject({
		name: "lookup",
		status: "completed",
		output: { ok: true },
	});
	emit({ type: "message_end", message: complete });
	expect(state.partial()).toBeUndefined();
	expect(state.messages()).toContainEqual(complete);
});

test("reconnects and reloads the open session without replaying its turn", async () => {
	const { state, socket, sockets } = await setup();
	state.setDraft("Hi");
	flush();
	await state.send();
	expect(socket.commands).toContainEqual(
		expect.objectContaining({ op: "turn", text: "Hi" }),
	);
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	socket.close();
	flush();
	expect(state.connection()).toBe("disconnected");
	await vi.advanceTimersByTimeAsync(1500);
	flush();
	expect(sockets[1].commands.map(({ op }) => op)).toEqual(["watch", "attach"]);
	expect(sockets[1].commands[1].sessionId).toBe("new-id");
	expect(state.connection()).toBe("connected");
	expect(state.messages()).toEqual([
		{ role: "user", content: "Saved history" },
	]);
});

test("rejects unsupported attachments before a turn is sent", async () => {
	const { state } = await setup();
	state.addImages([
		new File(["PDF"], "document.pdf", { type: "application/pdf" }),
	]);
	flush();
	expect(state.images()).toEqual([]);
	expect(state.error()).toContain("JPEG, PNG, GIF, or WebP");
});

test("encodes attachments, retains the draft on rejection, and clears it after success", async () => {
	const { socket, state } = await setup();
	const file = new File(["apple"], "apple.png", { type: "image/png" });
	state.addImages([file]);
	state.setDraft("Describe it");
	socket.turnError = "IMAGE_INPUT_UNSUPPORTED";
	flush();
	await state.send();
	flush();
	expect(state.error()).toContain("model does not support image input");
	expect(state.images()).toEqual([file]);
	expect(state.draft()).toBe("Describe it");
	expect(socket.commands.at(-1)).toMatchObject({
		op: "turn",
		text: "Describe it",
		images: [{ mimeType: "image/png", data: "YXBwbGU=" }],
	});
	socket.turnError = undefined;
	await state.send();
	flush();
	expect(state.images()).toEqual([]);
	expect(state.draft()).toBe("");
});

test("creates and attaches one chat on first send and retries in the same session", async () => {
	const { state, socket } = await setup(undefined, true);
	await state.startDraft();
	await state.send();
	expect(socket.commands.map(({ op }) => op)).toEqual(["watch"]);

	const file = new File(["apple"], "apple.png", { type: "image/png" });
	state.addImages([file]);
	state.setDraft("Describe the apple");
	socket.turnError = "IMAGE_INPUT_UNSUPPORTED";
	flush();
	const first = state.send();
	await state.send();
	await first;
	flush();
	expect(socket.commands.map(({ op }) => op)).toEqual([
		"watch",
		"create",
		"attach",
		"turn",
	]);
	expect(socket.commands.at(-1)).toMatchObject({
		sessionId: "new-id",
		text: "Describe the apple",
		images: [{ mimeType: "image/png", data: "YXBwbGU=" }],
	});
	expect(state.session()).toBe("new-id");
	expect(state.draft()).toBe("Describe the apple");
	expect(state.images()).toEqual([file]);

	socket.turnError = undefined;
	await state.send();
	flush();
	expect(socket.commands.map(({ op }) => op)).toEqual([
		"watch",
		"create",
		"attach",
		"turn",
		"turn",
	]);
	expect(state.draft()).toBe("");
	expect(state.images()).toEqual([]);
});

test("does not start a chat or generate an image for an ambiguous model", async () => {
	const { state, socket } = await setup({
		capabilities: { default: { status: "ambiguous" } },
	});
	expect(state.chatEnabled()).toBe(false);
	expect(state.imageEnabled()).toBe(false);
	const commands = socket.commands.length;
	state.setDraft("Hi");
	flush();
	await state.send();
	await state.generateImage();
	expect(socket.commands).toHaveLength(commands);
});

test("sends a reference image and can reopen the generated history", async () => {
	const { state, socket } = await setup({
		capabilities: {
			default: {
				status: "ready",
				capabilities: { chat: false, generateImage: true, imageInput: true },
			},
		},
	});
	state.addImages([new File(["apple"], "apple.png", { type: "image/png" })]);
	state.setDraft("Draw an apple");
	flush();
	await state.generateImage();
	flush();
	expect(socket.commands).toContainEqual(
		expect.objectContaining({
			op: "generate_image",
			images: [{ mimeType: "image/png", data: "YXBwbGU=" }],
		}),
	);
	expect(state.readOnly()).toBe(true);
	expect(state.images()).toEqual([]);
	const id = state.session();
	if (!id) throw new Error("Generated session was not selected");
	await state.startDraft();
	flush();
	expect(state.draft()).toBe("");
	expect(state.session()).toBeUndefined();
	await state.open(id);
	flush();
	expect(state.readOnly()).toBe(true);
	expect(state.messages()).toContainEqual(
		expect.objectContaining({ role: "Image result" }),
	);
});
