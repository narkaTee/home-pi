import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PiSession } from "@home-pi/pi-runtime";
import { DirectoryConfigStore } from "../src/config-store.js";
import { PiService } from "../src/pi-service.js";

test("session deletion blocks concurrent opens and repeated deletes", async () => {
	const root = await mkdtemp(join(tmpdir(), "session-delete-"));
	const store = new DirectoryConfigStore(root);
	await store.init();
	let release = () => {};
	let entered = () => {};
	const pending = new Promise<void>((resolve) => {
		release = resolve;
	});
	const started = new Promise<void>((resolve) => {
		entered = resolve;
	});
	const service = new PiService(
		store,
		root,
		async () =>
			({
				sessionId: "same-id",
				messages: [],
				subscribe: () => () => {},
				dispose: () => {},
			}) as unknown as PiSession,
	);
	try {
		await service.createSession("default");
		const original = store.getProfile.bind(store);
		store.getProfile = async (id) => {
			entered();
			await pending;
			return original(id);
		};
		const deletion = service.deleteSession("default", "same-id");
		await started;
		await assert.rejects(
			service.openSession("default", "same-id"),
			/SESSION_BUSY/,
		);
		await assert.rejects(
			service.deleteSession("default", "same-id"),
			/SESSION_BUSY/,
		);
		release();
		await deletion;
	} finally {
		release();
		await rm(root, { recursive: true, force: true });
	}
});

test("idle eviction resets on open and waits until a running turn settles", async (t) => {
	const idle = 10 * 60 * 1000;
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const root = await mkdtemp(join(tmpdir(), "session-idle-"));
	const store = new DirectoryConfigStore(root);
	await store.init();
	let finish = () => {};
	const turn = new Promise<void>((resolve) => {
		finish = resolve;
	});
	let disposed = 0;
	const service = new PiService(
		store,
		root,
		async () =>
			({
				sessionId: "idle-id",
				messages: [],
				subscribe: () => () => {},
				prompt: () => turn,
				dispose: () => {
					disposed++;
				},
			}) as unknown as PiSession,
	);
	const events: string[] = [];
	service.subscribe((event) => events.push(event.type));
	try {
		await service.createSession("default");
		t.mock.timers.tick(idle - 1);
		await service.openSession("default", "idle-id");
		t.mock.timers.tick(idle - 1);
		assert.equal(disposed, 0);
		await service.startTurn("default", "idle-id", "hello");
		t.mock.timers.tick(idle * 2);
		assert.equal(disposed, 0);
		finish();
		await new Promise((resolve) => setImmediate(resolve));
		t.mock.timers.tick(idle - 1);
		assert.equal(disposed, 0);
		t.mock.timers.tick(1);
		assert.equal(disposed, 1);
		assert.equal(events.at(-1), "session_deleted");
		assert.deepEqual(await service.listSessions("default"), []);
	} finally {
		finish();
		await rm(root, { recursive: true, force: true });
	}
});

test("session registry creates, observes, and protects active sessions", async () => {
	const root = await mkdtemp(join(tmpdir(), "session-service-"));
	const store = new DirectoryConfigStore(root);
	await store.init();
	let finish = () => {};
	let started = () => {};
	const began = new Promise<void>((resolve) => {
		started = resolve;
	});
	const pending = new Promise<void>((resolve) => {
		finish = resolve;
	});
	const service = new PiService(
		store,
		root,
		async () =>
			({
				sessionId: "test-id",
				messages: [],
				subscribe: () => () => {},
				prompt: async () => {
					started();
					await pending;
				},
				dispose: () => {},
			}) as unknown as PiSession,
	);
	const events: string[] = [];
	const unsubscribe = service.subscribe((event) => events.push(event.type));
	try {
		assert.deepEqual(await service.createSession("default"), {
			profileId: "default",
			sessionId: "test-id",
		});
		assert.equal(
			(await service.listSessions("default"))[0].sessionId,
			"test-id",
		);
		await service.startTurn("default", "test-id", "hello");
		await began;
		await assert.rejects(
			service.deleteSession("default", "test-id"),
			/SESSION_BUSY/,
		);
		await assert.rejects(
			service.startTurn("default", "test-id", "second"),
			/SESSION_BUSY/,
		);
		finish();
		await new Promise((resolve) => setImmediate(resolve));
		await service.deleteSession("default", "test-id");
		assert.deepEqual(events, [
			"session_created",
			"session_updated",
			"session_updated",
			"turn_finished",
			"session_deleted",
		]);
	} finally {
		finish();
		unsubscribe();
		await rm(root, { recursive: true, force: true });
	}
});
