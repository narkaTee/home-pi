import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	copyFile,
	mkdir,
	readdir,
	readFile,
	rm,
	writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { test } from "../../test-support/fixtures.js";

async function cleanVm(root: string) {
	const base = join(root, "base");
	const clean = join(root, "clean");
	const bin = join(root, "bin");
	for (const dir of [base, bin, join(root, "dev")]) await mkdir(dir);
	for (const script of ["dev/haos", "dev/haos-clean"])
		await copyFile(script, join(root, script));
	for (const file of ["frozen", "prepared.qcow2", "working.qcow2", "api-token"])
		await writeFile(join(base, file), `dev ${file}`);
	await writeFile(join(root, "firmware"), "");

	const commands = {
		"qemu-img": 'for file; do :; done\necho clean > "$file"',
		"qemu-system-x86_64": 'printf "%s\\n" "$*" >> "$QEMU_LOG"',
		curl: `echo '{"state":"RUNNING"}'`,
		node: `if [[ $1 == */fixtures.mjs ]]; then exit 0; fi\nexec "${process.execPath}" "$@"`,
	};
	for (const [name, body] of Object.entries(commands))
		await writeFile(join(bin, name), `#!/usr/bin/env bash\n${body}\n`, {
			mode: 0o755,
		});

	const qemuLog = join(root, "qemu.log");
	await writeFile(qemuLog, "");
	function run(script: string, args: string[], env = {}) {
		return spawnSync("bash", [join(root, "dev", script), ...args], {
			env: {
				...process.env,
				PATH: `${bin}:${process.env.PATH}`,
				QEMU_LOG: qemuLog,
				HAOS_DIR: base,
				HAOS_CLEAN_DIR: clean,
				HAOS_FIRMWARE: join(root, "firmware"),
				...env,
			},
			encoding: "utf8",
			timeout: 10000,
		});
	}
	async function baseFiles() {
		const names = (await readdir(base)).sort();
		return Promise.all(
			names.map(async (name) => [
				name,
				await readFile(join(base, name), "utf8"),
			]),
		);
	}
	return { base, clean, qemuLog, run, baseFiles };
}

test("clean VM keeps its disk across starts and leaves the dev VM alone", async ({
	tempDir,
}) => {
	const { base, clean, qemuLog, run, baseFiles } = await cleanVm(tempDir);
	const before = await baseFiles();
	const disk = join(clean, "working.qcow2");

	const first = run("haos-clean", ["start"]);
	assert.equal(first.status, 0, first.stderr);
	await writeFile(disk, "installed");
	assert.equal(run("haos-clean", ["start"]).status, 0);
	assert.equal(await readFile(disk, "utf8"), "installed");

	const qemu = await readFile(qemuLog, "utf8");
	assert.ok(qemu.includes(disk));
	assert.ok(!qemu.includes(join(base, "working.qcow2")));
	assert.ok(!qemu.includes("18799"));

	assert.equal(run("haos-clean", ["reset"]).status, 0);
	assert.equal(await readFile(disk, "utf8"), "clean\n");
	assert.deepEqual(await baseFiles(), before);
});

test("clean VM refuses a disk made from a different prepared image", async ({
	tempDir,
}) => {
	const { base, run } = await cleanVm(tempDir);
	assert.equal(run("haos-clean", ["start"]).status, 0);
	await writeFile(join(base, "prepared.qcow2"), "a rebuilt prepared image");
	const stale = run("haos-clean", ["start"]);
	assert.equal(stale.status, 1);
	assert.match(stale.stderr, /haos-clean reset/);
	assert.equal(run("haos-clean", ["reset"]).status, 0);
	assert.equal(run("haos-clean", ["start"]).status, 0);
});

test("clean VM rejects sync, a shared directory and a missing prepared image", async ({
	tempDir,
}) => {
	const { base, run, baseFiles } = await cleanVm(tempDir);
	const before = await baseFiles();
	for (const command of ["sync", "sync-roam"])
		assert.equal(run("haos-clean", [command]).status, 1);
	assert.equal(
		run("haos-clean", ["reset"], { HAOS_CLEAN_DIR: base }).status,
		1,
	);
	assert.deepEqual(await baseFiles(), before);

	await rm(join(base, "prepared.qcow2"));
	assert.match(run("haos-clean", ["start"]).stderr, /dev\/haos setup/);
});

test("dev VM still forwards the Roam port by default", async ({ tempDir }) => {
	const { base, qemuLog, run } = await cleanVm(tempDir);
	assert.equal(run("haos", ["start"]).status, 0);
	const qemu = await readFile(qemuLog, "utf8");
	assert.ok(qemu.includes(join(base, "working.qcow2")));
	assert.ok(qemu.includes("hostfwd=tcp:127.0.0.1:18799-:18799"));
});
