import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { test } from "../../test-support/fixtures.js";
import { fingerprint, installedApp } from "../helpers/haos-sync.ts";

test("HAOS deployment selects the requested app when both are installed", () => {
	const response = JSON.stringify({
		result: "ok",
		data: {
			apps: [
				{
					slug: "local_home_pi",
					state: "started",
					version: "1",
					version_latest: "1",
				},
				{
					slug: "local_home_pi_roam",
					state: "stopped",
					version: "1",
					version_latest: "2",
				},
			],
		},
	});
	assert.equal(installedApp(response), "started current");
	assert.equal(installedApp(response, "local_home_pi_roam"), "stopped update");
});

test("HAOS fingerprints track file contents and paths but ignore Python caches", async ({
	tempDir,
}) => {
	const file = join(tempDir, "source.py");
	const hash = () => fingerprint(tempDir, (name) => name === "__pycache__");
	await writeFile(file, "first");
	const before = hash();
	await mkdir(join(tempDir, "__pycache__"));
	await writeFile(join(tempDir, "__pycache__", "source.pyc"), "cache");
	assert.equal(hash(), before);
	await writeFile(file, "second");
	assert.notEqual(hash(), before);
});

const mockSsh = String.raw`#!/usr/bin/env bash
set -eu
for cmd; do :; done
case "$cmd" in
  'ha apps list --raw-json')
    if [[ -f $VM/version ]]; then
      printf '{"result":"ok","data":{"addons":[{"slug":"local_home_pi","version":"%s","version_latest":"%s","state":"%s"}]}}\n' "$(<"$VM/version")" "$(<"$VM/latest")" "$(<"$VM/state")"
    else
      printf '{"result":"ok","data":{"addons":[]}}\n'
    fi
    ;;
  'ha store reload')
    echo reload >> "$VM/actions"
    if [[ -f $VM/timeout ]]; then
      rm "$VM/timeout"
      echo 'Error: Post "http://supervisor/store/reload": context deadline exceeded' >&2
      exit 1
    fi
    cp "$HAOS_LOCAL_APPS_DIR/home_pi/config.yaml" "$VM/latest"
    ;;
  'ha apps install local_home_pi')
    echo install >> "$VM/actions"
    cp "$VM/latest" "$VM/version"
    echo stopped > "$VM/state"
    ;;
  'ha apps rebuild --force local_home_pi'|'ha apps update local_home_pi')
    [[ -f $HAOS_APP_DATA_DIR/agent/shared/settings.json ]]
    if [[ $cmd == *update* ]]; then
      echo update >> "$VM/actions"
      cp "$VM/latest" "$VM/version"
    else
      echo rebuild >> "$VM/actions"
      if [[ -f $VM/fail-rebuild ]]; then
        rm "$VM/fail-rebuild"
        exit 1
      fi
    fi
    ;;
  'ha apps start local_home_pi')
    echo start >> "$VM/actions"
    echo started > "$VM/state"
    ;;
  'ha core restart')
    echo restart-core >> "$VM/actions"
    if [[ -f $VM/fail-core ]]; then
      rm "$VM/fail-core"
      exit 1
    fi
    ;;
  *target=/mnt/data/supervisor/homeassistant/custom_components*)
    mkdir -p "$VM/custom_components/home_pi"
    tar -xf - -C "$VM/custom_components/home_pi"
    ;;
  *) sh -c "$cmd" ;;
esac
`;

async function fakeVm(root: string) {
	const bin = join(root, "bin");
	const vm = join(root, "vm");
	async function put(path: string, value: string, mode = 0o644) {
		const file = join(root, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, value, { mode });
	}
	for (const source of [
		"dev/haos",
		"dev/helpers/haos-app-context.ts",
		"dev/helpers/haos-sync.ts",
		"dev/helpers/prepare-config.ts",
		"dev/helpers/sync-config",
	]) {
		const target = join(root, source);
		await mkdir(dirname(target), { recursive: true });
		await copyFile(resolve(source), target);
	}
	await put("package.json", '{"type":"module"}');
	for (const file of [
		"package-lock.json",
		".npmrc",
		".dockerignore",
		"apps/home-pi/Dockerfile",
	])
		await put(file, "");
	await put("packages/pi-web/index.js", "first");
	await put("apps/home-pi/config.yaml", "0.1.0\n");
	await put("apps/home-pi/translations/en.yaml", "configuration: {}\n");
	await put("ha-integration/custom_components/home_pi/manifest.json", "{}");
	await put("ha-integration/custom_components/home_pi/__init__.py", "first");
	await put("vm/api-token", "fake-token");
	await put("configs/shared/settings.json", "{}");
	await put("bin/ssh", mockSsh, 0o755);
	await put("bin/sleep", "#!/bin/sh\nexit 0\n", 0o755);
	await put(
		"bin/curl",
		"#!/bin/sh\nprintf '%s\\n' '{\"components\":[\"demo\"]}'\n",
		0o755,
	);
	await put(
		"bin/node",
		`#!/bin/bash
if [[ $1 == */fixtures.mjs ]]; then echo fixtures >> "$VM/actions"; exit 0; fi
exec "${process.execPath}" "$@"
`,
		0o755,
	);

	const env = {
		...process.env,
		PATH: `${bin}:${process.env.PATH}`,
		VM: vm,
		HAOS_DIR: vm,
		HAOS_LOCAL_APPS_DIR: join(vm, "apps"),
		HAOS_APP_DATA_DIR: join(vm, "data"),
		HOME_PI_CONFIG_DIR: join(root, "configs"),
	};

	async function sync(expected: string[], status = 0) {
		await put("vm/actions", "");
		const result = spawnSync("bash", ["dev/haos", "sync"], {
			cwd: root,
			env,
			encoding: "utf8",
			timeout: 10000,
		});
		assert.equal(
			result.status,
			status,
			result.error?.message ?? result.stderr + result.stdout,
		);
		const calls = await readFile(join(vm, "actions"), "utf8");
		assert.deepEqual(calls.trim().split("\n").filter(Boolean), expected);
	}
	return { put, sync };
}

test("HAOS sync runs only the changed deployment phases", {
	timeout: 20000,
}, async ({ tempDir }) => {
	const { put, sync } = await fakeVm(tempDir);
	await put("vm/timeout", "");
	await sync(["reload", "reload", "install", "start", "restart-core"]);
	await sync([]);

	await put("packages/pi-web/index.js", "second");
	await sync(["rebuild"]);

	await put("ha-integration/custom_components/home_pi/__init__.py", "second");
	await sync(["restart-core"]);

	await put("apps/home-pi/config.yaml", "0.2.0\n");
	await sync(["reload", "update"]);
});

test("HAOS sync retries interrupted app and integration deployments", {
	timeout: 20000,
}, async ({ tempDir }) => {
	const { put, sync } = await fakeVm(tempDir);
	await sync(["reload", "install", "start", "restart-core"]);
	await put("packages/pi-web/index.js", "second");
	await put("vm/fail-rebuild", "");
	await sync(["rebuild"], 1);

	// Even reverting the attempted change must not skip the next deployment.
	await put("packages/pi-web/index.js", "first");
	await sync(["reload", "rebuild"]);

	await put("ha-integration/custom_components/home_pi/__init__.py", "second");
	await put("vm/fail-core", "");
	await sync(["restart-core"], 1);
	await sync(["restart-core"]);
});
