import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import {
	createSession,
	listSessions,
	type PiSession,
} from "@home-pi/pi-runtime";
import { createServer, DirectoryConfigStore, PiService } from "../src/index.js";

test("Pi session history survives idle eviction and reopens by Pi ID", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const root = await mkdtemp(join(tmpdir(), "pi-session-storage-"));
	try {
		const store = new DirectoryConfigStore(join(root, "data"));
		await store.init();
		const profile = await store.createProfile("Test");
		const cwd = join(root, "workspace");
		await mkdir(cwd);
		await store.save("models.json", {
			providers: {
				localtest: {
					baseUrl: "http://localhost:12345/v1",
					api: "openai-completions",
					apiKey: "unused",
					models: [{ id: "model" }],
				},
			},
		});
		await writeFile(
			join(store.profileDir(profile.id), "settings.json"),
			JSON.stringify({
				defaultProvider: "localtest",
				defaultModel: "model",
				defaultTools: [],
			}),
		);
		const resources = {
			profileDir: store.profileDir(profile.id),
			sharedDir: store.sharedDir,
			cwd,
		};
		const session = await createSession(resources);
		const id = session.sessionId;
		assert.deepEqual(await readdir(join(resources.profileDir, "sessions")), []);
		session.sessionManager.appendMessage({
			role: "user",
			content: "stored message",
			timestamp: Date.now(),
		});
		session.dispose();
		const files = await readdir(join(resources.profileDir, "sessions"));
		assert.equal(files.length, 1);
		const listed = await listSessions(resources);
		assert.equal(listed.length, 1);
		assert.equal(listed[0].id, id);
		const privateCwd = store.workspaceDir(profile.id);
		const restored = await createSession(
			{ ...resources, cwd: privateCwd },
			{ sessionId: id },
		);
		try {
			assert.equal(restored.sessionId, id);
			assert.equal(restored.sessionManager.getCwd(), privateCwd);
			assert.ok(
				restored.messages.some(
					(m) => m.role === "user" && m.content === "stored message",
				),
			);
		} finally {
			restored.dispose();
		}
		const service = new PiService(store);
		await service.openSession(profile.id, id);
		t.mock.timers.tick(10 * 60 * 1000 - 1);
		assert.equal(service.sessionSnapshot(profile.id, id).sessionId, id);
		t.mock.timers.tick(1);
		assert.throws(
			() => service.sessionSnapshot(profile.id, id),
			/SESSION_LOST/,
		);
		assert.equal((await service.listSessions(profile.id))[0].sessionId, id);
		await service.openSession(profile.id, id);
		assert.ok(
			service
				.sessionSnapshot(profile.id, id)
				.messages.some(
					(message) =>
						message.role === "user" && message.content === "stored message",
				),
		);
		t.mock.timers.tick(10 * 60 * 1000);
		await assert.rejects(
			createSession(
				{ ...resources, profileDir: store.profileDir("default") },
				{ sessionId: id },
			),
			/SESSION_LOST/,
		);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test("profile deletion rejects active turns and disposes idle sessions", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-profile-delete-"));
	const store = new DirectoryConfigStore(root);
	await store.init();
	const profile = await store.createProfile("Test");
	let release!: () => void;
	let started!: () => void;
	const running = new Promise<void>((resolve) => {
		started = resolve;
	});
	const wait = new Promise<void>((resolve) => {
		release = resolve;
	});
	let disposed = false;
	const factory = async () =>
		({
			sessionId: "pi-id",
			prompt: async () => {
				started();
				await wait;
			},
			messages: [],
			getLastAssistantText: () => "ok",
			dispose: () => {
				disposed = true;
			},
		}) as unknown as PiSession;
	const runtime = new PiService(store, root, factory);
	const app = await createServer({
		store,
		profiles: store,
		runtime,
		publicDir: resolve("packages/pi-web/dist/client"),
		access: { allowRequest: () => true, authorize: () => true },
	});
	try {
		await mkdir(join(store.profileDir(profile.id), "sessions"));
		await writeFile(
			join(store.profileDir(profile.id), "sessions", "history.jsonl"),
			"history",
		);
		const turn = runtime.conversation("hello", undefined, profile.id);
		await running;
		assert.equal(
			(
				await app.inject({
					method: "DELETE",
					url: `/api/profiles/${profile.id}`,
				})
			).statusCode,
			409,
		);
		assert.equal(disposed, false);
		await stat(join(store.profileDir(profile.id), "sessions", "history.jsonl"));
		release();
		assert.equal((await turn).sessionId, "pi-id");
		assert.equal(
			(
				await app.inject({
					method: "DELETE",
					url: `/api/profiles/${profile.id}`,
				})
			).statusCode,
			204,
		);
		assert.equal(disposed, true);
		await assert.rejects(stat(store.profileDir(profile.id)), {
			code: "ENOENT",
		});
	} finally {
		release();
		await app.close();
		await rm(root, { recursive: true, force: true });
	}
});
