import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DirectoryConfigStore } from "../src/config-store/directory.js";
import {
	InvalidProfileId,
	ProfileNotFound,
} from "../src/config-store/index.js";

test("directory store resolves private workspaces lazily", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "config-store-directory-"));
	t.after(() => rm(root, { force: true, recursive: true }));
	const store = new DirectoryConfigStore(root);
	await store.init();
	await store.createProfile("Older profile", "old");
	await rm(store.workspaceDir("old"), { recursive: true });
	await assert.rejects(store.resolveProfile("missing"), ProfileNotFound);
	await assert.rejects(store.resolveProfile("bad.id"), InvalidProfileId);
	const expected = {
		profileDir: store.profileDir("old"),
		cwd: store.workspaceDir("old"),
		sharedDir: store.sharedDir,
	};
	assert.deepEqual(
		await store.resolveProfile("old", { ensureWorkspace: false }),
		expected,
	);
	await assert.rejects(stat(store.workspaceDir("old")), { code: "ENOENT" });
	assert.deepEqual(await store.resolveProfile("old"), expected);
	assert.ok((await stat(store.workspaceDir("old"))).isDirectory());
	assert.notEqual((await store.resolveProfile("default")).cwd, expected.cwd);
});
