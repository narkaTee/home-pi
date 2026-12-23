import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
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
import { test } from "vitest";

async function writeJson(path: string, value: unknown) {
	await writeFile(path, JSON.stringify(value));
}

async function readJson(path: string) {
	return JSON.parse(await readFile(path, "utf8"));
}

test("standalone helper re-syncs config without replacing runtime data", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "pi-helper-"));
	t.onTestFinished(() => rm(root, { recursive: true, force: true }));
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
	const up = () => execFileSync(resolve("dev/standalone"), ["up"], { env });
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

async function mockStandalone(root: string) {
	const bin = join(root, "bin");
	const data = join(root, "data");
	const config = join(root, "config");
	const log = join(root, "podman.log");
	await mkdir(bin);
	await mkdir(data);
	await mkdir(config);
	await writeFile(join(data, ".home-pi-standalone-data"), "");
	await writeFile(join(data, "session"), "saved");
	await writeFile(
		join(bin, "podman"),
		'#!/bin/sh\nprintf "%s\\n" "$1" >> "$PODMAN_LOG"\nif [ "$1" = build ]; then exit 29; fi\n',
		{ mode: 0o755 },
	);
	function run(args: string[], input?: string, overrides?: NodeJS.ProcessEnv) {
		return spawnSync(resolve("dev/standalone"), args, {
			encoding: "utf8",
			input,
			env: {
				...process.env,
				PATH: `${bin}:${process.env.PATH}`,
				HOME_PI_CONFIG_DIR: config,
				HOME_PI_STANDALONE_DATA: data,
				PODMAN_LOG: log,
				...overrides,
			},
		});
	}
	return { run, data, config, log };
}

test("a failed standalone build does not replace the running container", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "pi-helper-build-"));
	t.onTestFinished(() => rm(root, { recursive: true, force: true }));
	const { run, log } = await mockStandalone(root);
	const result = run(["up"]);
	assert.equal(result.status, 29, result.stderr);
	assert.equal(await readFile(log, "utf8"), "build\n");
});

test("standalone reset requires confirmation and leaves configuration intact", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "pi-helper-reset-"));
	t.onTestFinished(() => rm(root, { recursive: true, force: true }));
	const { run, data, config, log } = await mockStandalone(root);
	const declined = run(["reset"], "n\n");
	assert.equal(declined.status, 0, declined.stderr);
	assert.equal(await readFile(join(data, "session"), "utf8"), "saved");
	await assert.rejects(stat(log), { code: "ENOENT" });
	const blocked = run(["reset"], "y\n", { HOME_PI_CONFIG_DIR: data });
	assert.equal(blocked.status, 1);
	assert.match(blocked.stderr, /data must be separate/);
	await assert.rejects(stat(log), { code: "ENOENT" });
	const confirmed = run(["reset"], "y\n");
	assert.equal(confirmed.status, 0, confirmed.stderr);
	assert.equal(await readFile(log, "utf8"), "container\nrm\n");
	await assert.rejects(stat(data), { code: "ENOENT" });
	assert.ok((await stat(config)).isDirectory());
});
