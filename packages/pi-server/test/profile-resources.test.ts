import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DirectoryConfigStore } from "../src/config-store/directory.js";
import { createProfileResources } from "../src/profile-resources.js";

test("resolves private workspaces lazily and respects an explicit shared workspace", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "profile-resources-"));
	t.after(() => rm(root, { force: true, recursive: true }));
	const store = new DirectoryConfigStore(root);
	await store.init();
	await store.createProfile("Older profile", "old");
	await rm(store.workspaceDir("old"), { recursive: true });
	const profiles = createProfileResources(store);
	await assert.rejects(profiles.resolve("missing"), { code: "ENOENT" });
	const expected = {
		profileDir: store.profileDir("old"),
		cwd: store.workspaceDir("old"),
		sharedDir: store.sharedDir,
	};
	assert.deepEqual(
		await profiles.resolve("old", { ensureWorkspace: false }),
		expected,
	);
	await assert.rejects(stat(store.workspaceDir("old")), { code: "ENOENT" });
	assert.deepEqual(await profiles.resolve("old"), expected);
	assert.ok((await stat(store.workspaceDir("old"))).isDirectory());
	const shared = createProfileResources(store, root);
	assert.equal((await shared.resolve("old")).cwd, root);
	assert.equal((await shared.resolve("default")).cwd, root);
});
