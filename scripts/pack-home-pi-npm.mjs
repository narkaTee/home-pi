import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	copyFile,
	mkdir,
	mkdtemp,
	readFile,
	rm,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	npmPackageNames as names,
	npmWorkspaces as workspaces,
} from "./home-pi-npm-packages.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const app = await readFile(join(root, "apps/home-pi/config.yaml"), "utf8");
const version = app.match(/^version:[\t ]*"(\d+\.\d+\.\d+)"[\t ]*$/m)?.[1];
assert.ok(
	version,
	"Expected a final release version in apps/home-pi/config.yaml",
);

const manifests = await Promise.all(
	workspaces.map(async (workspace) =>
		JSON.parse(
			await readFile(join(root, `packages/${workspace}/package.json`), "utf8"),
		),
	),
);
for (const [index, manifest] of manifests.entries()) {
	assert.equal(manifest.name, names[index]);
	assert.equal(manifest.version, version, `Version mismatch: ${manifest.name}`);
	assert.ok(!manifest.private, `${manifest.name} is private`);
	assert.equal(manifest.publishConfig?.access, "public", manifest.name);
	for (const dependencies of [
		manifest.dependencies,
		manifest.devDependencies,
	]) {
		for (const [name, pin] of Object.entries(dependencies ?? {})) {
			if (names.includes(name)) {
				assert.equal(
					pin,
					version,
					`${manifest.name} must pin ${name} to ${version}`,
				);
			}
		}
	}
}

function npm(args, options = {}) {
	return execFileSync("npm", args, { cwd: root, stdio: "inherit", ...options });
}

function exportPaths(entry) {
	return typeof entry === "string"
		? [entry]
		: Object.values(entry).flatMap(exportPaths);
}

const destination = resolve(process.argv[2] ?? ".local/npm-release");
const scratch = await mkdtemp(join(tmpdir(), "home-pi-npm-"));
try {
	npm(["run", "check", "-w", names[0]]);
	for (const name of names.slice(1)) npm(["run", "build", "-w", name]);

	const tarballs = [];
	const jsonOutput = { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] };
	const pack = ["pack", "--json", "--ignore-scripts"];
	for (const [index, manifest] of manifests.entries()) {
		const workspace = workspaces[index];
		const [{ files: sourceFiles }] = JSON.parse(
			npm([...pack, "--dry-run", "-w", manifest.name], jsonOutput),
		);
		const stage = join(scratch, workspace);
		await mkdir(stage);
		// Let npm select the files, then add the central license in staging only.
		for (const { path } of sourceFiles) {
			const destination = join(stage, path);
			await mkdir(dirname(destination), { recursive: true });
			await copyFile(join(root, "packages", workspace, path), destination);
		}
		await copyFile(join(root, "LICENSE"), join(stage, "LICENSE"));
		const [{ filename, files }] = JSON.parse(
			npm([...pack, "--no-workspaces", "--pack-destination", scratch], {
				...jsonOutput,
				cwd: stage,
			}),
		);
		const packed = new Set(files.map(({ path }) => path));
		for (const path of [
			"LICENSE",
			"README.md",
			...exportPaths(manifest.exports),
		]) {
			assert.ok(
				packed.has(path.replace(/^\.\//, "")),
				`${manifest.name} is missing ${path}`,
			);
		}
		tarballs.push(filename);
	}

	const consumer = join(scratch, "consumer");
	await mkdir(consumer);
	await copyFile(join(root, ".npmrc"), join(consumer, ".npmrc"));
	await writeFile(
		join(consumer, "package.json"),
		JSON.stringify({ private: true }),
	);
	const standalone = JSON.parse(
		await readFile(join(root, "apps/pi-server/package.json"), "utf8"),
	);
	npm(
		[
			"install",
			"--ignore-scripts",
			"--no-audit",
			"--no-fund",
			"--no-package-lock",
			"--no-workspaces",
			`@fastify/static@${standalone.dependencies["@fastify/static"]}`,
			...tarballs.map((name) => join(scratch, name)),
		],
		{ cwd: consumer },
	);
	const smoke = join(consumer, "check.mjs");
	await copyFile(join(root, "scripts/smoke-home-pi-npm.mjs"), smoke);
	execFileSync(process.execPath, [smoke], { cwd: consumer, stdio: "inherit" });

	await mkdir(destination, { recursive: true });
	for (const filename of tarballs) {
		const output = join(destination, filename);
		await copyFile(join(scratch, filename), output);
		console.log(output);
	}
} finally {
	await rm(scratch, { recursive: true, force: true });
}
