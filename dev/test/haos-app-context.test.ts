import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	lstat,
	mkdir,
	readdir,
	readFile,
	stat,
	writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "../../test-support/fixtures.js";
import { stageHaosApp, stageHaosRoamApp } from "../helpers/haos-app-context.ts";

const npmPolicy =
	"min-release-age=2\nmin-release-age-exclude[]=@home-pi/*\nignore-scripts=true\n";

test("HAOS staging includes the Supervisor build inputs but not local runtime data", async ({
	tempDir: temp,
}) => {
	const root = join(temp, "repo");
	const context = join(temp, "context");
	const fixtures = [
		"package.json",
		"package-lock.json",
		".dockerignore",
		"apps/home-pi/Dockerfile",
		"apps/home-pi/config.yaml",
		"apps/home-pi/translations/en.yaml",
		"apps/home-pi/src/index.ts",
		"apps/home-pi/dist/index.js",
		"apps/home-pi-roam/config.yaml",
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
	await writeFile(join(root, ".npmrc"), npmPolicy);
	const localManifest = 'version: "0.1.0"\nslug: home_pi\n';
	const releaseManifest = `${localManifest}image: ghcr.io/narkatee/home-pi\n`;
	await writeFile(join(root, "apps/home-pi/config.yaml"), releaseManifest);
	await mkdir(context);
	stageHaosApp(root, context);

	assert.deepEqual((await readdir(context)).sort(), [
		".dockerignore",
		".npmrc",
		"Dockerfile",
		"apps",
		"config.yaml",
		"package-lock.json",
		"package.json",
		"packages",
		"translations",
	]);
	assert.equal(await readFile(join(context, ".npmrc"), "utf8"), npmPolicy);
	assert.equal(
		await readFile(join(context, "Dockerfile"), "utf8"),
		"apps/home-pi/Dockerfile",
	);
	assert.equal(
		await readFile(join(context, "config.yaml"), "utf8"),
		localManifest,
	);
	assert.equal(
		await readFile(join(context, "apps/home-pi/build-manifest.yaml"), "utf8"),
		releaseManifest,
	);
	assert.equal(
		await readFile(join(context, "translations/en.yaml"), "utf8"),
		"apps/home-pi/translations/en.yaml",
	);
	for (const path of [
		"apps/home-pi/src/index.ts",
		"packages/pi-runtime/src/index.ts",
	])
		assert.equal(await readFile(join(context, path), "utf8"), path);
	for (const path of [
		"apps/home-pi/config.yaml",
		"apps/home-pi/dist",
		"apps/home-pi-roam/config.yaml",
		"apps/pi-server/data",
		"packages/pi-runtime/node_modules",
		"packages/pi-web/dist",
		".local",
	])
		await assert.rejects(stat(join(context, path)), { code: "ENOENT" });
});

test("Roam staging copies the app and plugin without the npm workspace", async ({
	tempDir: temp,
}) => {
	const root = join(temp, "repo");
	const context = join(temp, "context");
	const app = "apps/home-pi-roam";
	const plugin = "packages/pi-roam-home-pi-profiles";
	for (const path of [
		"package.json",
		"package-lock.json",
		"packages/protocol/generated/roam-assist.js",
		`${app}/Dockerfile`,
		`${app}/config.yaml`,
		`${app}/runtime/package-lock.json`,
		`${app}/data/local.json`,
		`${plugin}/package.json`,
		`${plugin}/plugin.json`,
		`${plugin}/node_modules/dependency/index.js`,
	]) {
		const file = join(root, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, path);
	}
	await writeFile(join(root, ".npmrc"), npmPolicy);
	await mkdir(context);
	stageHaosRoamApp(root, context);

	assert.deepEqual((await readdir(context)).sort(), [
		".npmrc",
		"Dockerfile",
		"config.yaml",
		"plugins",
		"runtime",
	]);
	assert.equal(await readFile(join(context, ".npmrc"), "utf8"), npmPolicy);
	for (const name of ["package.json", "plugin.json"])
		assert.equal(
			await readFile(join(context, "plugins", "profiles", name), "utf8"),
			`${plugin}/${name}`,
		);
	await assert.rejects(stat(join(context, "plugins/profiles/node_modules")), {
		code: "ENOENT",
	});
});

test("Roam dev staging uses the workspace protocol without a registry", async ({
	tempDir: temp,
}) => {
	const root = join(temp, "repo");
	const context = join(temp, "context");
	const name = "@home-pi/protocol";
	const plugin = "packages/pi-roam-home-pi-profiles/package.json";
	const manifest = JSON.stringify({
		name: "home-pi-profiles",
		version: "0.2.0",
		dependencies: { [name]: "0.2.0" },
	});
	const validator = "export const marker = 'from checkout';\n";
	for (const [path, data] of Object.entries({
		"package.json": JSON.stringify({
			private: true,
			workspaces: ["packages/*"],
		}),
		".npmrc": npmPolicy,
		"apps/home-pi-roam/Dockerfile": "",
		[plugin]: manifest,
		"packages/protocol/package.json": JSON.stringify({
			name,
			version: "0.2.0",
			files: ["generated"],
		}),
		"packages/protocol/generated/roam-assist.js": validator,
	})) {
		const file = join(root, path);
		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, data);
	}

	stageHaosRoamApp(root, context, { localProtocol: true });
	const staged = join(context, "plugins/profiles");
	assert.equal(await readFile(join(root, plugin), "utf8"), manifest);
	assert.equal(
		JSON.parse(await readFile(join(staged, "package.json"), "utf8"))
			.dependencies[name],
		"file:./home-pi-protocol-0.2.0.tgz",
	);
	execFileSync(
		"npm",
		[
			"install",
			"--userconfig",
			join(context, ".npmrc"),
			"--offline",
			"--no-audit",
			"--no-fund",
		],
		{ cwd: staged },
	);
	const installed = join(staged, "node_modules", name);
	assert.ok((await lstat(installed)).isDirectory());
	assert.equal(
		await readFile(join(installed, "generated/roam-assist.js"), "utf8"),
		validator,
	);
});
