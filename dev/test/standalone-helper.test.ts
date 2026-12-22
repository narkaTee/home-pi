import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	mkdir,
	mkdtemp,
	readFile,
	rm,
	stat,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

async function writeJson(path: string, value: unknown) {
	await writeFile(path, JSON.stringify(value));
}

async function readJson(path: string) {
	return JSON.parse(await readFile(path, "utf8"));
}

test("standalone helper re-syncs config without replacing runtime data", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "pi-helper-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const bin = join(root, "bin");
	const config = join(root, "config");
	const data = join(root, "data");
	const profile = join(config, "profiles", "ai-task");
	const targetProfile = join(data, "profiles", "ai-task");
	await mkdir(bin);
	await mkdir(join(config, "shared"), { recursive: true });
	await mkdir(join(profile, "sessions"), { recursive: true });
	await writeJson(join(profile, "profile.json"), {
		id: "ai-task",
		name: "AI Task",
	});
	await writeJson(join(profile, "settings.json"), { defaultModel: "first" });
	await writeFile(
		join(profile, "sessions", "not-config.jsonl"),
		"not configuration",
	);
	const defaults = { defaultProvider: "a", defaultModel: "one" };
	await writeJson(join(config, "shared", "settings.json"), defaults);
	await writeFile(
		join(bin, "podman"),
		'#!/bin/sh\nif [ "$1 $2" = "container exists" ]; then exit 1; fi\nif [ "$1" = run ]; then printf "%s\\n" "$@" > "$RUN_ARGS"; fi\nexit 0\n',
		{ mode: 0o755 },
	);
	const env = {
		...process.env,
		PATH: `${bin}:${process.env.PATH}`,
		HOME_PI_CONFIG_DIR: config,
		HOME_PI_STANDALONE_DATA: data,
		BRAVE_SEARCH_API_KEY: "fixture-secret",
		RUN_ARGS: join(root, "run-args"),
	};
	const up = () =>
		execFileSync(resolve("dev/standalone/standalone"), ["up"], { env });
	up();
	const runArgs = await readFile(env.RUN_ARGS, "utf8");
	assert.match(runArgs, /--env\nBRAVE_SEARCH_API_KEY\n/);
	assert.doesNotMatch(runArgs, /fixture-secret/);
	await assert.rejects(stat(join(data, "shared", "auth.json")), {
		code: "ENOENT",
	});
	await assert.rejects(stat(join(data, "profiles", "test")), {
		code: "ENOENT",
	});
	await assert.rejects(stat(join(targetProfile, "sessions")), {
		code: "ENOENT",
	});
	const shared = join(data, "shared", "settings.json");
	assert.deepEqual(await readJson(shared), defaults);
	assert.deepEqual(await readJson(join(targetProfile, "settings.json")), {
		defaultModel: "first",
	});

	await writeJson(shared, { defaultProvider: "b", defaultModel: "two" });
	await mkdir(join(targetProfile, "sessions"));
	await writeFile(
		join(targetProfile, "sessions", "saved.jsonl"),
		"runtime transcript",
	);
	await writeFile(join(targetProfile, "SYSTEM.md"), "runtime prompt");
	await writeJson(join(profile, "settings.json"), { defaultModel: "second" });
	up();
	assert.deepEqual(await readJson(shared), defaults);
	assert.deepEqual(await readJson(join(targetProfile, "settings.json")), {
		defaultModel: "second",
	});
	assert.equal(
		await readFile(join(targetProfile, "sessions", "saved.jsonl"), "utf8"),
		"runtime transcript",
	);
	assert.equal(
		await readFile(join(targetProfile, "SYSTEM.md"), "utf8"),
		"runtime prompt",
	);
});

test("staged config keeps workspace fixtures but not runtime and dependency files", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "pi-config-stage-"));
	t.after(() => rm(root, { recursive: true, force: true }));
	const source = join(root, "source");
	const stage = join(root, "stage");
	const data = join(root, "data");
	const profile = join(source, "profiles", "conversation");
	const workspace = join(profile, "workspace");
	await mkdir(join(workspace, ".pi"), { recursive: true });
	await mkdir(join(workspace, "node_modules"));
	await writeJson(join(profile, "profile.json"), {
		id: "conversation",
		name: "Conversation",
	});
	await writeJson(join(workspace, ".pi", "settings.json"), {
		defaultModel: "workspace-model",
	});
	await writeFile(join(workspace, "helper.sh"), "#!/bin/sh\n", { mode: 0o700 });
	const script = resolve("dev/sync-config");
	execFileSync("sh", [script, source, stage]);
	execFileSync("sh", [script, "--staged", stage, data]);
	const target = join(data, "profiles", "conversation", "workspace");
	assert.deepEqual(await readJson(join(target, ".pi", "settings.json")), {
		defaultModel: "workspace-model",
	});
	assert.equal((await stat(join(target, "helper.sh"))).mode & 0o777, 0o700);
	await assert.rejects(stat(join(target, "node_modules")), { code: "ENOENT" });
});
