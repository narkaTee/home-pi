import assert from "node:assert/strict";
import { mkdir, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { test } from "../../../test-support/fixtures.js";
import { ToolBridgeCredential } from "../src/config-store/tool-bridge-credential.js";

test("generates one owner-only token and reuses it on startup", async ({
	tempDir,
}) => {
	const first = await ToolBridgeCredential.load(tempDir);
	assert.match(first.token, /^[A-Za-z0-9_-]{43}$/);
	assert.equal(
		(await stat(join(tempDir, "assist-bridge-token"))).mode & 0o777,
		0o600,
	);
	assert.equal((await ToolBridgeCredential.load(tempDir)).token, first.token);
});

test("concurrent first starts return the same saved token", async ({
	tempDir,
}) => {
	const [left, right] = await Promise.all([
		ToolBridgeCredential.load(tempDir),
		ToolBridgeCredential.load(tempDir),
	]);
	assert.equal(left.token, right.token);
	assert.equal((await ToolBridgeCredential.load(tempDir)).token, left.token);
});

test("rotation persists a different owner-only token", async ({ tempDir }) => {
	const credential = await ToolBridgeCredential.load(tempDir);
	const original = credential.token;
	await credential.rotate();
	assert.notEqual(credential.token, original);
	assert.equal(
		(await ToolBridgeCredential.load(tempDir)).token,
		credential.token,
	);
	assert.equal(
		(await stat(join(tempDir, "assist-bridge-token"))).mode & 0o777,
		0o600,
	);
});

test("failed rotation leaves the active token unchanged", async ({
	tempDir,
}) => {
	const credential = await ToolBridgeCredential.load(tempDir);
	const original = credential.token;
	const path = join(tempDir, "assist-bridge-token");
	await rename(path, join(tempDir, "previous"));
	await mkdir(path);
	await assert.rejects(credential.rotate());
	assert.equal(credential.token, original);
});
