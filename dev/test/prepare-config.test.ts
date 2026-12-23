import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "vitest";
import { prepareConfig } from "../helpers/prepare-config.ts";

async function writeJson(path: string, value: unknown) {
	await writeFile(path, JSON.stringify(value));
}

test("prepares shared and profile files without including runtime or dependency data", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "pi-config-stage-"));
	t.onTestFinished(() => rm(root, { recursive: true, force: true }));
	const source = join(root, "source");
	const stage = join(root, "stage");
	const data = join(root, "data");
	const profile = join(source, "profiles", "conversation");
	const workspace = join(profile, "workspace");
	await mkdir(join(source, "shared"), { recursive: true });
	await writeJson(join(source, "shared", "auth.json"), {});
	await writeFile(join(source, "shared", "model-cache.json"), "cache");
	await mkdir(join(workspace, ".pi"), { recursive: true });
	await mkdir(join(workspace, "node_modules"));
	await mkdir(join(profile, "sessions"));
	await writeFile(
		join(profile, "sessions", "source.jsonl"),
		"transcript from source",
	);
	await writeJson(join(profile, "profile.json"), {
		id: "conversation",
		name: "Conversation",
	});
	await writeJson(join(profile, "settings.json"), {
		defaultModel: "profile-model",
	});
	await writeJson(join(workspace, ".pi", "settings.json"), {
		defaultModel: "workspace-model",
	});
	await writeFile(join(workspace, "helper.sh"), "#!/bin/sh\n", { mode: 0o700 });
	prepareConfig(source, stage);
	const stagedProfile = join(stage, "profiles", "conversation");
	assert.deepEqual((await readdir(stagedProfile)).sort(), [
		"profile.json",
		"settings.json",
		"workspace",
	]);
	assert.deepEqual((await readdir(join(stagedProfile, "workspace"))).sort(), [
		".pi",
		"helper.sh",
	]);
	assert.deepEqual(await readdir(join(stage, "shared")), ["auth.json"]);
	assert.equal(
		(await stat(join(stage, "shared", "auth.json"))).mode & 0o777,
		0o600,
	);

	const target = join(data, "profiles", "conversation");
	await mkdir(join(target, "sessions"), { recursive: true });
	await writeFile(
		join(target, "sessions", "runtime.jsonl"),
		"saved transcript",
	);
	execFileSync("sh", [resolve("dev/helpers/sync-config"), stage, data]);
	assert.deepEqual(
		JSON.parse(
			await readFile(join(target, "workspace", ".pi", "settings.json"), "utf8"),
		),
		{ defaultModel: "workspace-model" },
	);
	assert.equal(
		(await stat(join(target, "workspace", "helper.sh"))).mode & 0o777,
		0o700,
	);
	assert.deepEqual(await readdir(join(target, "sessions")), ["runtime.jsonl"]);
});

test("rejects invalid profile metadata and removes the partial bundle", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "pi-config-invalid-"));
	t.onTestFinished(() => rm(root, { recursive: true, force: true }));
	const source = join(root, "source");
	const stage = join(root, "stage");
	const profile = join(source, "profiles", "conversation");
	await mkdir(profile, { recursive: true });
	await writeJson(join(profile, "profile.json"), {
		id: "wrong",
		name: "Conversation",
	});
	assert.throws(
		() => prepareConfig(source, stage),
		/Expected profile ID conversation/,
	);
	await assert.rejects(stat(stage), { code: "ENOENT" });
});

test("does not follow symbolic links to files outside the config tree", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "pi-config-link-"));
	t.onTestFinished(() => rm(root, { recursive: true, force: true }));
	const source = join(root, "source");
	const stage = join(root, "stage");
	const outside = join(root, "outside.json");
	await mkdir(join(source, "shared"), { recursive: true });
	await writeJson(outside, {});
	await symlink(outside, join(source, "shared", "auth.json"));
	assert.throws(
		() => prepareConfig(source, stage),
		/Not a regular configuration file/,
	);
	await assert.rejects(stat(stage), { code: "ENOENT" });
});
