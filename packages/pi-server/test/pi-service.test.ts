import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	createSession,
	type PiSession,
	type RuntimeResources,
} from "@home-pi/pi-runtime";
import { DirectoryConfigStore } from "../src/config-store.js";
import { PiService } from "../src/pi-service.js";

test("service selects profile paths and retains a session's profile", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-profile-"));
	try {
		const store = new DirectoryConfigStore(dir);
		await store.init();
		const profile = await store.createProfile("Other");
		const seen: RuntimeResources[] = [];
		let disposed = 0;
		const factory = async (resources: RuntimeResources) => {
			seen.push(resources);
			return {
				sessionId: `session-${seen.length}`,
				prompt: async () => {},
				messages: [],
				getLastAssistantText: () => "ok",
				subscribe: () => () => {},
				dispose: () => {
					disposed++;
				},
			} as unknown as PiSession;
		};
		const service = new PiService(store, dir, factory);
		const first = await service.conversation("hello", undefined, profile.id);
		await service.conversation("again", first.sessionId);
		await assert.rejects(
			service.conversation("wrong", first.sessionId, "default"),
			/SESSION_PROFILE_MISMATCH/,
		);
		await service.conversation("new");
		assert.deepEqual(
			seen.map((item) => item.profileDir),
			[store.profileDir(profile.id), store.profileDir("default")],
		);
		assert.equal(seen[0].sharedDir, store.sharedDir);
		await service.prompt("one-shot", profile.id);
		await service.prompt("default");
		assert.deepEqual(
			seen.slice(2).map((item) => item.profileDir),
			[store.profileDir(profile.id), store.profileDir("default")],
		);
		assert.equal(disposed, 2);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("runtime reads profile Pi files, shared models and workspace context", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-runtime-"));
	try {
		const store = new DirectoryConfigStore(join(dir, "data"));
		await store.init();
		const other = await store.createProfile("Other");
		const cwd = join(dir, "workspace");
		await mkdir(cwd);
		await writeFile(join(cwd, "AGENTS.md"), "Workspace instructions");
		await store.save("models.json", {
			providers: {
				localtest: {
					baseUrl: "http://localhost:12345/v1",
					api: "openai-completions",
					apiKey: "unused",
					models: [{ id: "test-model" }],
				},
			},
		});
		for (const id of ["default", other.id]) {
			await writeFile(
				join(store.profileDir(id), "settings.json"),
				JSON.stringify({
					defaultProvider: "localtest",
					defaultModel: "test-model",
					defaultTools: [],
				}),
			);
			await writeFile(
				join(store.profileDir(id), "SYSTEM.md"),
				`Prompt for ${id}`,
			);
		}
		const marker = join(dir, "extension-started");
		await mkdir(join(store.profileDir(other.id), "extensions"));
		await writeFile(
			join(store.profileDir(other.id), "extensions", "example.js"),
			`import { writeFile } from 'node:fs/promises'; export default function(pi) { pi.on('session_start', async () => { await writeFile(${JSON.stringify(marker)}, 'started'); }); }`,
		);
		const resources = {
			profileDir: store.profileDir("default"),
			sharedDir: store.sharedDir,
			cwd,
		};
		const first = await createSession(resources);
		const second = await createSession({
			...resources,
			profileDir: store.profileDir(other.id),
		});
		try {
			assert.equal(first.model?.id, "test-model");
			assert.equal(second.model?.provider, "localtest");
			assert.equal(await readFile(marker, "utf8"), "started");
			assert.match(first.systemPrompt, /Prompt for default/);
			assert.match(second.systemPrompt, new RegExp(`Prompt for ${other.id}`));
			assert.match(first.systemPrompt, /Workspace instructions/);
			assert.deepEqual(first.getActiveToolNames(), []);
			await writeFile(
				join(resources.profileDir, "SYSTEM.md"),
				"Updated prompt",
			);
			await mkdir(join(cwd, ".pi"));
			await writeFile(
				join(cwd, ".pi", "settings.json"),
				JSON.stringify({ defaultTools: ["read"] }),
			);
			const updated = await createSession(resources);
			try {
				assert.match(updated.systemPrompt, /Updated prompt/);
				assert.deepEqual(updated.getActiveToolNames(), ["read"]);
				assert.match(first.systemPrompt, /Prompt for default/);
			} finally {
				updated.dispose();
			}
		} finally {
			first.dispose();
			second.dispose();
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
