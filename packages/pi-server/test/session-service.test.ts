import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PiSession, RuntimeResources } from "@home-pi/pi-runtime";
import { DirectoryConfigStore } from "../src/config-store.js";
import { ProfileActivity } from "../src/profile-activity.js";
import { createProfileResources } from "../src/profile-resources.js";
import { SessionService } from "../src/session-service.js";

function sessionService(
	store: DirectoryConfigStore,
	factory: () => Promise<PiSession>,
) {
	return new SessionService(
		createProfileResources(store),
		new ProfileActivity(),
		factory,
	);
}

test("loaded sessions are scoped to a profile even when Pi IDs match", async () => {
	const loaded: string[] = [];
	const resources = (id: string): RuntimeResources => ({
		profileDir: `/profiles/${id}`,
		cwd: `/profiles/${id}/workspace`,
		sharedDir: "/shared",
	});
	const service = new SessionService(
		{
			directory: async (id) => resources(id).profileDir,
			resolve: async (id) => resources(id),
		},
		new ProfileActivity(),
		async (profile) => {
			loaded.push(profile.cwd);
			return {
				sessionId: "same-id",
				subscribe: () => () => {},
				dispose: () => {},
				sessionManager: { getBranch: () => [] },
			} as unknown as PiSession;
		},
	);
	try {
		await service.createSession("kitchen");
		await service.createSession("garage");
		await service.openSession("kitchen", "same-id");
		assert.deepEqual(loaded, [
			"/profiles/kitchen/workspace",
			"/profiles/garage/workspace",
		]);
		await service.closeProfileSessions("kitchen");
		assert.throws(
			() => service.sessionSnapshot("kitchen", "same-id"),
			/SESSION_LOST/,
		);
		assert.equal(
			service.sessionSnapshot("garage", "same-id").profileId,
			"garage",
		);
	} finally {
		await service.close();
	}
});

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
	const service = sessionService(
		store,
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
	const shutdownStarted = Promise.withResolvers<void>();
	const shutdownRelease = Promise.withResolvers<void>();
	const service = sessionService(
		store,
		async () =>
			({
				sessionId: "idle-id",
				extensionRunner: {
					hasHandlers: (name: string) => name === "session_shutdown",
					async emit(event: unknown) {
						assert.deepEqual(event, {
							type: "session_shutdown",
							reason: "quit",
						});
						shutdownStarted.resolve();
						await shutdownRelease.promise;
					},
				},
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
		await shutdownStarted.promise;
		assert.equal(disposed, 0);
		const closed = service.close();
		shutdownRelease.resolve();
		await closed;
		assert.equal(disposed, 1);
		assert.equal(events.at(-1), "session_deleted");
		assert.deepEqual(await service.listSessions("default"), []);
	} finally {
		finish();
		shutdownRelease.resolve();
		await service.close();
		await rm(root, { recursive: true, force: true });
	}
});

test("server close aborts turns and drains runtimes already starting", {
	timeout: 5000,
}, async () => {
	const factoryStarted = Promise.withResolvers<void>();
	const factoryRelease = Promise.withResolvers<void>();
	const abortStarted = Promise.withResolvers<void>();
	const turn = Promise.withResolvers<void>();
	const lateShutdown = Promise.withResolvers<void>();
	const lateRelease = Promise.withResolvers<void>();
	const events: string[] = [];
	const service = new SessionService(
		{
			directory: async (id) => id,
			resolve: async (id) => ({ profileDir: id, cwd: id, sharedDir: "shared" }),
		},
		new ProfileActivity(),
		async ({ profileDir }) => {
			const late = profileDir === "late";
			if (late) {
				factoryStarted.resolve();
				await factoryRelease.promise;
			}
			return {
				sessionId: profileDir,
				messages: [],
				subscribe: () => () => {},
				prompt: () => turn.promise,
				async abort() {
					events.push("abort");
					abortStarted.resolve();
				},
				extensionRunner: {
					hasHandlers: () => true,
					async emit() {
						events.push(`shutdown:${profileDir}`);
						if (late) {
							lateShutdown.resolve();
							await lateRelease.promise;
						}
					},
				},
				dispose: () => events.push(`dispose:${profileDir}`),
			} as unknown as PiSession;
		},
	);
	try {
		await service.createSession("active");
		await service.startTurn("active", "active", "hello");
		const opening = assert.rejects(
			service.createSession("late"),
			/SERVER_SHUTDOWN/,
		);
		await factoryStarted.promise;
		const close = service.close();
		assert.equal(service.close(), close);
		await assert.rejects(service.createSession("rejected"), /SERVER_SHUTDOWN/);
		await abortStarted.promise;
		assert.deepEqual(events, ["abort"]);
		turn.resolve();
		factoryRelease.resolve();
		await opening;
		await lateShutdown.promise;
		assert.ok(!events.includes("dispose:late"));
		lateRelease.resolve();
		await close;
		assert.ok(events.indexOf("shutdown:active") > events.indexOf("abort"));
		assert.ok(
			events.indexOf("dispose:active") > events.indexOf("shutdown:active"),
		);
		assert.ok(events.indexOf("dispose:late") > events.indexOf("shutdown:late"));
	} finally {
		turn.resolve();
		factoryRelease.resolve();
		lateRelease.resolve();
		await service.close();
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
	const service = sessionService(
		store,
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
