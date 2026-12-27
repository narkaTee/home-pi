import assert from "node:assert/strict";
import { createSession, type PiSession } from "@home-pi/pi-runtime";
import type { WebSocket } from "ws";
import { createPiServices, createServer } from "../src/index.js";
import { test } from "./fixtures.js";

async function openSockets(app: Awaited<ReturnType<typeof createServer>>) {
	await app.ready();
	const sockets: WebSocket[] = [];
	return {
		async connect(headers?: Record<string, string>) {
			const socket = await app.injectWS("/api/sessions/ws", { headers });
			sockets.push(socket);
			return { ...inbox(socket), terminate: () => socket.terminate() };
		},
		[Symbol.dispose]() {
			for (const socket of sockets) socket.terminate();
		},
	};
}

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
}, async ({ store }) => {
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
	await using app = await createServer({
		store,
		sessions: service,
		access: {
			allowRequest: () => true,
			authorizeWebSocket: (req) => req.headers.origin === "http://localhost",
			authorize: (req, operation) =>
				operation !== "session:control" || req.headers["x-observer"] !== "1",
		},
	});
	using sockets = await openSockets(app);
	try {
		await assert.rejects(app.injectWS("/api/sessions/ws"), /403/);
		const observer = await sockets.connect({
			origin: "http://localhost",
			"x-observer": "1",
		});
		const client = await sockets.connect({ origin: "http://localhost" });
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
				imageInput: false,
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
		client.terminate();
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
	}
});

test("image generation saves view-only Pi sessions without loading a chat agent", {
	timeout: 5000,
}, async ({ store }) => {
	const image = {
		type: "image" as const,
		mimeType: "image/png",
		data: "aW1hZ2U=",
	};
	const reference = {
		type: "image" as const,
		mimeType: "image/jpeg",
		data: "cmVm",
	};
	const { type: _type, ...wireReference } = reference;
	const pending = Promise.withResolvers<void>();
	const { sessions } = createPiServices(store, {
		sessionFactory: async () => {
			throw new Error("An image session must not load a chat agent");
		},
		imageGenerator: async (_profile, text, images) => {
			if (text === "Fail") throw new Error("IMAGE_MODEL_UNAVAILABLE");
			assert.equal(text, "Draw fruit");
			assert.deepEqual(images, [reference]);
			await pending.promise;
			return { image, model: "test-image" };
		},
	});
	await using app = await createServer({
		store,
		sessions,
		access: {
			allowRequest: () => true,
			authorizeWebSocket: () => true,
			authorize: (req, operation) =>
				operation !== req.headers["x-deny-operation"],
		},
	});
	using sockets = await openSockets(app);
	try {
		for (const operation of ["session:create", "session:control"]) {
			const client = await sockets.connect({ "x-deny-operation": operation });
			client.send("denied", "generate_image", { text: "Draw fruit" });
			assert.deepEqual(await client.next(), {
				kind: "response",
				id: "denied",
				ok: false,
				error: "FORBIDDEN",
			});
		}
		const client = await sockets.connect();
		const viewer = await sockets.connect();
		viewer.send("watch", "watch");
		await viewer.next();
		client.send("generate", "generate_image", {
			text: "Draw fruit",
			images: [wireReference],
		});
		const started = (await viewer.next()) as {
			type: string;
			busy: boolean;
			sessionId: string;
		};
		assert.equal(started.type, "session_created");
		assert.equal(started.busy, true);
		viewer.send("attach", "attach", { sessionId: started.sessionId });
		const active = (await viewer.next()) as {
			result: { kind: string; busy: boolean };
		};
		assert.equal(active.result.kind, "image-generation");
		assert.equal(active.result.busy, true);
		pending.resolve();
		assert.deepEqual(await viewer.next(), {
			kind: "event",
			type: "session_event",
			profileId: "default",
			sessionId: started.sessionId,
			event: {
				type: "message_end",
				message: { role: "Image result", content: [image] },
			},
		});
		const generated = (await client.next()) as {
			ok: boolean;
			result: { sessionId: string; image: typeof image; model: string };
		};
		assert.equal(generated.ok, true);
		const { sessionId } = generated.result;
		assert.deepEqual(generated.result, {
			sessionId,
			image,
			model: "test-image",
		});
		const freshService = createPiServices(store, {
			sessionFactory: async () => {
				throw new Error("Unexpected chat agent");
			},
		}).sessions;
		const saved = (await freshService.openSession("default", sessionId))?.();
		assert.equal(saved?.kind, "image-generation");
		assert.deepEqual(
			saved?.messages.map(({ role, content }) => ({ role, content })),
			[
				{
					role: "user",
					content: [{ type: "text", text: "Draw fruit" }, reference],
				},
				{ role: "Image result", content: [image] },
			],
		);
		client.send("attach", "attach", { sessionId });
		assert.deepEqual(await client.next(), {
			kind: "response",
			id: "attach",
			ok: true,
			result: saved,
		});
		client.send("turn", "turn", { sessionId, text: "Now chat" });
		assert.deepEqual(await client.next(), {
			kind: "response",
			id: "turn",
			ok: false,
			error: "SESSION_READ_ONLY",
		});
		client.send("delete", "delete", { sessionId });
		assert.deepEqual(await client.next(), {
			kind: "event",
			type: "session_deleted",
			profileId: "default",
			sessionId,
		});
		assert.deepEqual(await client.next(), {
			kind: "response",
			id: "delete",
			ok: true,
		});
		client.send("fail", "generate_image", { text: "Fail" });
		assert.deepEqual(await client.next(), {
			kind: "response",
			id: "fail",
			ok: false,
			error: "IMAGE_MODEL_UNAVAILABLE",
		});
		const history = await sessions.listSessions("default");
		assert.equal(history.length, 1);
		const failed = (
			await sessions.openSession("default", history[0].sessionId)
		)?.();
		assert.equal(failed?.kind, "image-generation");
		assert.deepEqual(failed?.messages.at(-1)?.content, [
			{ type: "text", text: "Image generation failed." },
		]);
	} finally {
		pending.resolve();
	}
});

test("Assist tools run through the originating socket and expire before the next turn", {
	timeout: 5000,
}, async ({ store }) => {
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
	await using app = await createServer({
		store,
		sessions,
		access: {
			allowRequest: () => true,
			authorize: () => true,
			authorizeWebSocket: () => true,
			allowToolBridge: async (req) =>
				req.headers.authorization === "Bearer test-bridge",
		},
		toolBridge: "external",
	});
	using sockets = await openSockets(app);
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
	const owner = await sockets.connect({ authorization: "Bearer test-bridge" });
	const other = await sockets.connect();
	other.send("deny", "turn", { ...target, text: "first", assist });
	assert.deepEqual(await other.next(), {
		kind: "response",
		id: "deny",
		ok: false,
		error: "FORBIDDEN",
	});
	other.send("deny-prompt", "turn", {
		...target,
		text: "first",
		systemPrompt: "Override",
	});
	assert.deepEqual(await other.next(), {
		kind: "response",
		id: "deny-prompt",
		ok: false,
		error: "FORBIDDEN",
	});
	owner.send("attach", "attach", target);
	await owner.next();
	owner.send("invalid-prompt", "turn", {
		...target,
		text: "first",
		systemPrompt: " ",
	});
	assert.deepEqual(await owner.next(), {
		kind: "response",
		id: "invalid-prompt",
		ok: false,
		error: "INVALID_INPUT",
	});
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
	owner.send("first", "turn", {
		...target,
		text: "first",
		assist,
		systemPrompt: "Override",
	});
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
