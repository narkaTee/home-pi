import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PiSession } from "@home-pi/pi-runtime";
import { DirectoryConfigStore } from "../src/config-store.js";
import { PiService } from "../src/pi-service.js";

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
			"session_deleted",
		]);
	} finally {
		finish();
		unsubscribe();
		await rm(root, { recursive: true, force: true });
	}
});
