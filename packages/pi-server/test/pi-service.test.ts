import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	createSession,
	type PiSession,
	type Profile,
	type RuntimeResources,
} from "@home-pi/pi-runtime";
import { DirectoryConfigStore } from "../src/config-store.js";
import { PiService } from "../src/pi-service.js";

test("server resolves a profile once per session and passes shared resources", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-profile-"));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	const profile = {
		defaultProvider: "test",
		defaultModel: "one",
		systemPrompt: "first",
		tools: [],
	};
	await store.save("profile.json", profile);
	const seen: Array<{ profile: Profile; resources: RuntimeResources }> = [];
	const factory = async (value: Profile, resources: RuntimeResources) => {
		seen.push({ profile: value, resources });
		return {
			prompt: async () => {},
			messages: [],
			getLastAssistantText: () => "ok",
		} as unknown as PiSession;
	};
	const resources = { agentDir: dir, cwd: "/tmp" };
	const service = new PiService(store, resources, factory);
	try {
		const first = await service.conversation("hello");
		await store.save("profile.json", { ...profile, systemPrompt: "second" });
		await service.conversation("again", first.sessionId);
		await service.conversation("new");
		assert.equal(seen.length, 2);
		assert.equal(seen[0].profile.systemPrompt, "first");
		assert.equal(seen[1].profile.systemPrompt, "second");
		assert.deepEqual(seen[0].resources, resources);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("runtime rejects enabled tools even when called directly", async () => {
	await assert.rejects(
		createSession(
			{ defaultProvider: "x", defaultModel: "x", tools: ["bash"] },
			{ agentDir: "/tmp", cwd: "/tmp" },
		),
		/tools are not supported/,
	);
});
