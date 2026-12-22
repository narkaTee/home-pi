import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createSession, type PiSession } from "@home-pi/pi-runtime";
import type { WebSocket } from "ws";
import {
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "../src/index.js";

function inbox(socket: WebSocket) {
	const queued: unknown[] = [];
	let receive: ((message: unknown) => void) | undefined;
	socket.on("message", (data) => {
		const message: unknown = JSON.parse(data.toString());
		if (receive) {
			const resolve = receive;
			receive = undefined;
			resolve(message);
		} else queued.push(message);
	});
	return {
		send(id: string, op: string, fields: Record<string, unknown> = {}) {
			socket.send(JSON.stringify({ id, op, profileId: "default", ...fields }));
		},
		next() {
			return queued.length
				? Promise.resolve(queued.shift())
				: new Promise((resolve) => {
						receive = resolve;
					});
		},
	};
}

test("WebSocket coordinates discovery, attachment and live turns", {
	timeout: 5000,
}, async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-ws-"));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	let finish = () => {};
	const turn = new Promise<void>((resolve) => {
		finish = resolve;
	});
	const inputs = ["text"];
	let promptImages: unknown;
	const { sessions: service } = createPiServices(store, {
		sessionFactory: async () => {
			let emit: (event: unknown) => void = () => {};
			return {
				sessionId: "pi-id",
				messages: [],
				sessionManager: { getBranch: () => [] },
				subscribe: (listener: typeof emit) => {
					emit = listener;
				},
				model: { input: inputs },
				prompt: async (_text: string, options?: { images?: unknown }) => {
					promptImages = options?.images;
					emit({ type: "message_update" });
					await turn;
				},
				dispose: () => {},
			} as unknown as PiSession;
		},
	});
	let release = () => {};
	let entered = () => {};
	const listing = new Promise<void>((resolve) => {
		release = resolve;
	});
	const started = new Promise<void>((resolve) => {
		entered = resolve;
	});
	const list = service.listSessions.bind(service);
	service.listSessions = async (id) => {
		const snapshot = await list(id);
		entered();
		await listing;
		return snapshot;
	};
	const app = await createServer({
		store,
		sessions: service,
		access: {
			allowRequest: () => true,
			authorizeWebSocket: (req) => req.headers.origin === "http://localhost",
			authorize: (req, operation) =>
				operation !== "session:control" || req.headers["x-observer"] !== "1",
		},
	});
	const sockets: WebSocket[] = [];
	try {
		await app.ready();
		await assert.rejects(app.injectWS("/api/sessions/ws"), /403/);
		for (const observer of [true, false])
			sockets.push(
				await app.injectWS("/api/sessions/ws", {
					headers: {
						origin: "http://localhost",
						...(observer ? { "x-observer": "1" } : {}),
					},
				}),
			);
		const observer = inbox(sockets[0]);
		const client = inbox(sockets[1]);
		observer.send("list", "watch");
		await started;
		client.send("new", "create");
		assert.deepEqual(await client.next(), {
			kind: "response",
			id: "new",
			ok: true,
			result: { profileId: "default", sessionId: "pi-id" },
		});
		release();
		assert.deepEqual(await observer.next(), {
			kind: "response",
			id: "list",
			ok: true,
			result: {
				profileId: "default",
				sessions: [{ profileId: "default", sessionId: "pi-id", busy: false }],
			},
		});
		const target = { sessionId: "pi-id" };
		observer.send("history", "attach", target);
		assert.deepEqual(await observer.next(), {
			kind: "response",
			id: "history",
			ok: true,
			result: {
				profileId: "default",
				sessionId: "pi-id",
				busy: false,
				messages: [],
			},
		});
		observer.send("denied", "turn", { ...target, text: "hello" });
		assert.deepEqual(await observer.next(), {
			kind: "response",
			id: "denied",
			ok: false,
			error: "FORBIDDEN",
		});
		const image = { mimeType: "image/png", data: "aW1hZ2U=" };
		for (const images of [
			[{ ...image, mimeType: "application/pdf" }],
			[{ ...image, data: "not base64" }],
			[
				{
					...image,
					data: Buffer.alloc(10 * 1024 * 1024 + 1).toString("base64"),
				},
			],
		]) {
			client.send("invalid", "turn", { ...target, text: "hello", images });
			assert.deepEqual(await client.next(), {
				kind: "response",
				id: "invalid",
				ok: false,
				error: "INVALID_INPUT",
			});
		}
		client.send("unsupported", "turn", {
			...target,
			text: "hello",
			images: [image],
		});
		assert.deepEqual(await client.next(), {
			kind: "response",
			id: "unsupported",
			ok: false,
			error: "IMAGE_INPUT_UNSUPPORTED",
		});
		inputs.push("image");
		const maxImage = {
			...image,
			data: Buffer.alloc(10 * 1024 * 1024).toString("base64"),
		};
		client.send("run", "turn", {
			...target,
			text: "hello",
			images: [maxImage],
		});
		assert.deepEqual(await observer.next(), {
			kind: "event",
			type: "session_updated",
			profileId: "default",
			sessionId: "pi-id",
			busy: true,
		});
		assert.deepEqual(await observer.next(), {
			kind: "event",
			type: "session_event",
			profileId: "default",
			sessionId: "pi-id",
			event: { type: "message_update" },
		});
		assert.deepEqual(await client.next(), {
			kind: "response",
			id: "run",
			ok: true,
		});
		assert.deepEqual(promptImages, [{ type: "image", ...maxImage }]);
		sockets[1].terminate();
		assert.equal(service.sessionSnapshot("default", "pi-id").busy, true);
		finish();
		await observer.next();
		assert.deepEqual(await observer.next(), {
			kind: "event",
			type: "turn_finished",
			profileId: "default",
			sessionId: "pi-id",
			event: { status: "completed" },
		});
		observer.send("delete", "delete", target);
		assert.deepEqual(await observer.next(), {
			kind: "event",
			type: "session_deleted",
			profileId: "default",
			sessionId: "pi-id",
		});
		assert.deepEqual(await observer.next(), {
			kind: "response",
			id: "delete",
			ok: true,
		});
	} finally {
		release();
		finish();
		for (const socket of sockets) socket.terminate();
		await app.close();
		await rm(dir, { recursive: true, force: true });
	}
});

test("Assist tools run through the originating socket and expire before the next turn", {
	timeout: 5000,
}, async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "pi-assist-ws-"));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	const name = "remote_turn_on";
	let invoke: (() => Promise<unknown>) | undefined;
	const { sessions } = createPiServices(store, {
		sessionFactory: async (profile, options) => {
			const session = await createSession(profile, options);
			session.prompt = async (text) => {
				if (text === "first") {
					assert.ok(session.getActiveToolNames().includes(name));
					const tool = session.getToolDefinition(name);
					assert.ok(tool);
					invoke = () =>
						tool.execute(
							"pi-tool-call",
							{ name: "Demo Light" },
							undefined,
							undefined,
							{} as Parameters<typeof tool.execute>[4],
						);
					assert.deepEqual(((await invoke()) as { details: unknown }).details, {
						state: "on",
					});
				} else {
					assert.ok(!session.getActiveToolNames().includes(name));
					assert.ok(invoke);
					await assert.rejects(invoke, /no longer available/);
				}
			};
			return session;
		},
	});
	const app = await createServer({
		store,
		sessions,
		access: {
			allowRequest: () => true,
			authorize: () => true,
			authorizeWebSocket: () => true,
			authorizeTurnTools: (req) =>
				req.headers.authorization === "Bearer test-bridge",
		},
	});
	const sockets: WebSocket[] = [];
	t.after(async () => {
		for (const socket of sockets) socket.terminate();
		await app.close();
		await rm(dir, { recursive: true, force: true });
	});
	await app.ready();
	const { sessionId } = await sessions.createSession("default");
	const target = { sessionId };
	const assist = {
		prompt: "Assist",
		tools: [
			{
				name,
				description: "Turn on",
				parameters: {
					type: "object",
					properties: { name: { type: "string" } },
				},
			},
		],
	};
	const socket = await app.injectWS("/api/sessions/ws", {
		headers: { authorization: "Bearer test-bridge" },
	});
	const plain = await app.injectWS("/api/sessions/ws");
	sockets.push(socket, plain);
	const owner = inbox(socket);
	const other = inbox(plain);
	other.send("deny", "turn", { ...target, text: "first", assist });
	assert.deepEqual(await other.next(), {
		kind: "response",
		id: "deny",
		ok: false,
		error: "FORBIDDEN",
	});
	owner.send("attach", "attach", target);
	await owner.next();
	const longName = "x".repeat(65);
	owner.send("invalid-offer", "turn", {
		...target,
		text: "first",
		assist: {
			...assist,
			tools: [...assist.tools, { ...assist.tools[0], name: longName }],
		},
	});
	assert.deepEqual(await owner.next(), {
		kind: "response",
		id: "invalid-offer",
		ok: false,
		error: "INVALID_INPUT",
		detail: `Remote tool "${longName}" has a name of 65 characters. The bridge limit is 64.`,
	});
	assert.equal(sessions.sessionSnapshot("default", sessionId).busy, false);
	owner.send("first", "turn", { ...target, text: "first", assist });
	await owner.next(); // session_updated, busy
	const call = await owner.next();
	assert.deepEqual(call, {
		kind: "tool_call",
		profileId: "default",
		...target,
		turnId: "first",
		callId: "1",
		name,
		arguments: { name: "Demo Light" },
	});
	assert.deepEqual(await owner.next(), {
		kind: "response",
		id: "first",
		ok: true,
	});
	const result = {
		...target,
		turnId: "first",
		callId: "1",
		result: { data: { state: "on" }, error: false },
	};
	other.send("inject", "tool_result", result);
	assert.deepEqual(await other.next(), {
		kind: "response",
		id: "inject",
		ok: false,
		error: "FORBIDDEN",
	});
	owner.send("reply", "tool_result", result);
	assert.deepEqual(await owner.next(), {
		kind: "response",
		id: "reply",
		ok: true,
	});
	await owner.next(); // session_updated, idle
	assert.deepEqual(await owner.next(), {
		kind: "event",
		profileId: "default",
		...target,
		type: "turn_finished",
		event: { status: "completed" },
	});
	owner.send("duplicate", "tool_result", result);
	assert.deepEqual(await owner.next(), {
		kind: "response",
		id: "duplicate",
		ok: false,
		error: "INVALID_INPUT",
	});
	owner.send("second", "turn", { ...target, text: "second" });
	const frames: unknown[] = [];
	for (let i = 0; i < 4; i++) frames.push(await owner.next());
	assert.deepEqual(
		frames.find(
			(frame) => (frame as { type?: string }).type === "turn_finished",
		),
		{
			kind: "event",
			type: "turn_finished",
			profileId: "default",
			...target,
			event: { status: "completed" },
		},
	);
});
