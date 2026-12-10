import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PiSession } from "@home-pi/pi-runtime";
import { publicDir } from "@home-pi/pi-web";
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
				prompt: async () => {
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
		publicDir,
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
		client.send("run", "turn", { ...target, text: "hello" });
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
