import assert from "node:assert/strict";
import {
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "vitest";
import { stageHaosApp } from "../helpers/haos-app-context.ts";

test("HAOS staging includes the Supervisor build inputs but not local runtime data", async (t) => {
	const temp = await mkdtemp(join(tmpdir(), "haos-context-"));
	t.onTestFinished(() => rm(temp, { recursive: true, force: true }));
	const root = join(temp, "repo");
	const context = join(temp, "context");
	const fixtures = [
		"package.json",
		"package-lock.json",
		".dockerignore",
		"apps/home-pi/Dockerfile",
		"apps/home-pi/config.yaml",
		"apps/home-pi/src/index.ts",
		"apps/home-pi/dist/index.js",
		"apps/pi-server/data/session.jsonl",
		"packages/pi-runtime/src/index.ts",
		"packages/pi-runtime/node_modules/dependency/index.js",
		"packages/pi-web/dist/client/index.js",
		".local/configs/shared/auth.json",
	];
	for (const path of fixtures) {
		const file = join(root, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, path);
	}
	await mkdir(context);
	stageHaosApp(root, context);

	assert.deepEqual((await readdir(context)).sort(), [
		".dockerignore",
		"Dockerfile",
		"apps",
		"config.yaml",
		"package-lock.json",
		"package.json",
		"packages",
	]);
	assert.equal(
		await readFile(join(context, "Dockerfile"), "utf8"),
		"apps/home-pi/Dockerfile",
	);
	assert.equal(
		await readFile(join(context, "config.yaml"), "utf8"),
		"apps/home-pi/config.yaml",
	);
	for (const path of [
		"apps/home-pi/src/index.ts",
		"packages/pi-runtime/src/index.ts",
	])
		assert.equal(await readFile(join(context, path), "utf8"), path);
	for (const path of [
		"apps/home-pi/config.yaml",
		"apps/home-pi/dist",
		"apps/pi-server/data",
		"packages/pi-runtime/node_modules",
		"packages/pi-web/dist",
		".local",
	])
		await assert.rejects(stat(join(context, path)), { code: "ENOENT" });
});
