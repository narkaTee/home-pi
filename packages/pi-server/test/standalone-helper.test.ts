import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

test("standalone helper overwrites shared settings on restart", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-helper-"));
	try {
		const bin = join(root, "bin");
		const config = join(root, "config");
		const data = join(root, "data");
		await mkdir(bin);
		await mkdir(config);
		await writeFile(
			join(bin, "podman"),
			'#!/bin/sh\nif [ "$1 $2" = "container exists" ]; then exit 1; fi\nif [ "$1" = run ]; then printf "%s\\n" "$@" > "$RUN_ARGS"; fi\nexit 0\n',
			{ mode: 0o755 },
		);
		await writeFile(join(config, "auth.json"), "{}\n");
		await writeFile(
			join(config, "settings.json"),
			JSON.stringify({ defaultProvider: "a", defaultModel: "one" }),
		);
		const env = {
			...process.env,
			PATH: `${bin}:${process.env.PATH}`,
			HOME_PI_PI_CONFIG: config,
			HOME_PI_STANDALONE_DATA: data,
			BRAVE_SEARCH_API_KEY: "fixture-secret",
			RUN_ARGS: join(root, "run-args"),
		};
		const script = resolve("dev/standalone/standalone");
		execFileSync(script, ["up"], { env });
		const runArgs = await readFile(env.RUN_ARGS, "utf8");
		assert.match(runArgs, /--env\nBRAVE_SEARCH_API_KEY\n/);
		assert.doesNotMatch(runArgs, /fixture-secret/);
		const shared = join(data, "shared", "settings.json");
		assert.deepEqual(JSON.parse(await readFile(shared, "utf8")), {
			defaultProvider: "a",
			defaultModel: "one",
		});
		await writeFile(
			shared,
			JSON.stringify({ defaultProvider: "b", defaultModel: "two" }),
		);
		execFileSync(script, ["up"], { env });
		assert.deepEqual(JSON.parse(await readFile(shared, "utf8")), {
			defaultProvider: "a",
			defaultModel: "one",
		});
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
