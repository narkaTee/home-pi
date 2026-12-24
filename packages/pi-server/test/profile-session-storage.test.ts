import assert from "node:assert/strict";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	createImageSession,
	createSession,
	listSessions,
} from "@home-pi/pi-runtime";
import { vi } from "vitest";
import { createPiServices } from "../src/index.js";
import { test } from "./fixtures.js";

test("deleting a saved session removes only its own files", async ({
	store,
}) => {
	const profile = await store.resolveProfile("default");
	const first = await createImageSession(profile, "First", []);
	const second = await createImageSession(profile, "Second", []);
	const file = (id: string) =>
		join(profile.profileDir, "files", id, "image.png");
	for (const { sessionId } of [first, second]) {
		await mkdir(join(profile.profileDir, "files", sessionId), {
			recursive: true,
		});
		await writeFile(file(sessionId), sessionId);
	}
	const { sessions } = createPiServices(store);
	await sessions.deleteSession("default", first.sessionId);
	assert.deepEqual(await readdir(join(profile.profileDir, "files")), [
		second.sessionId,
	]);
	assert.equal(
		await readFile(file(second.sessionId), "utf8"),
		second.sessionId,
	);
	assert.deepEqual(
		(await sessions.listSessions("default")).map(({ sessionId }) => sessionId),
		[second.sessionId],
	);
});

test("Pi session history survives idle eviction and reopens by Pi ID", async ({
	tempDir: root,
	store,
	onTestFinished,
}) => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	onTestFinished(() => {
		vi.useRealTimers();
	});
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
	const { sessions: service } = createPiServices(store);
	await service.openSession(profile.id, id);
	vi.advanceTimersByTime(10 * 60 * 1000 - 1);
	assert.equal(service.sessionSnapshot(profile.id, id).sessionId, id);
	vi.advanceTimersByTime(1);
	assert.throws(() => service.sessionSnapshot(profile.id, id), /SESSION_LOST/);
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
	vi.advanceTimersByTime(10 * 60 * 1000);
	await service.close();
	await assert.rejects(
		createSession(
			{ ...resources, profileDir: store.profileDir("default") },
			{ sessionId: id },
		),
		/SESSION_LOST/,
	);
});
