import assert from "node:assert/strict";
import { link, mkdir, readdir, readFile, stat, unlink } from "node:fs/promises";
import { join } from "node:path";
import { test } from "../../../test-support/fixtures.js";
import {
	replacePrivateFile,
	withPrivateStagedFile,
} from "../src/config-store/private-file.js";

test("publishes an owner-only file and leaves no stage after replacing it", async ({
	tempDir,
}) => {
	const target = join(tempDir, "credential");
	await replacePrivateFile(target, "original");
	await replacePrivateFile(target, "replacement");
	assert.equal(await readFile(target, "utf8"), "replacement");
	assert.equal((await stat(target)).mode & 0o777, 0o600);
	assert.deepEqual(await readdir(tempDir), ["credential"]);
});

test("cleans up the stage after a publication failure", async ({ tempDir }) => {
	const target = join(tempDir, "credential");
	const failure = new Error("Could not publish");
	await assert.rejects(
		withPrivateStagedFile(target, "contents", async () => {
			throw failure;
		}),
		(error) => error === failure,
	);
	assert.deepEqual(await readdir(tempDir), []);
});

test("reports cleanup failure after linking a private file", async ({
	tempDir,
}) => {
	const target = join(tempDir, "credential");
	await assert.rejects(
		withPrivateStagedFile(target, "contents", async (temp) => {
			await link(temp, target);
			await unlink(temp);
			await mkdir(temp);
		}),
		{ code: "EISDIR" },
	);
	assert.equal(await readFile(target, "utf8"), "contents");
});
