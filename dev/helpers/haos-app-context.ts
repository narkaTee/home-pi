import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Assemble the source tree expected by Supervisor's local add-on build. */
export function stageHaosApp(root: string, context: string) {
	for (const name of [
		"package.json",
		"package-lock.json",
		".npmrc",
		".dockerignore",
	])
		cpSync(join(root, name), join(context, name));
	const appDir = join(root, "apps", "home-pi");
	for (const name of ["Dockerfile", "translations"])
		cpSync(join(appDir, name), join(context, name), { recursive: true });
	const manifest = readFileSync(join(appDir, "config.yaml"), "utf8");
	// Omit the registry image so Supervisor builds from the staged source.
	writeFileSync(
		join(context, "config.yaml"),
		manifest.replace(/^image:[^\r\n]*(?:\r?\n|$)/m, ""),
	);

	for (const directory of ["apps", "packages"]) {
		const source = join(root, directory);
		cpSync(source, join(context, directory), {
			recursive: true,
			verbatimSymlinks: true,
			filter(path) {
				const name = basename(path);
				if (name === "node_modules" || name === "dist") return false;
				if (directory === "apps" && name === "data") return false;
				// Supervisor scans nested directories for add-on manifests, too.
				return !["home-pi", "home-pi-roam"].some(
					(app) => path === join(root, "apps", app, "config.yaml"),
				);
			},
		});
	}
	// The bundle still needs the manifest version, but Supervisor must not
	// discover another app at apps/home-pi/config.yaml.
	writeFileSync(
		join(context, "apps", "home-pi", "build-manifest.yaml"),
		manifest,
	);
}

/** Stage Roam and its plugin without the root npm workspace. */
export function stageHaosRoamApp(
	root: string,
	context: string,
	{ localProtocol = false } = {},
) {
	const profiles = resolve(context, "plugins", "profiles");
	const options = {
		recursive: true,
		verbatimSymlinks: true,
		filter: (path: string) =>
			!["node_modules", "dist", "data"].includes(basename(path)),
	};
	cpSync(join(root, "apps", "home-pi-roam"), context, options);
	cpSync(join(root, ".npmrc"), join(context, ".npmrc"));
	cpSync(join(root, "packages", "pi-roam-home-pi-profiles"), profiles, options);
	if (!localProtocol) return;

	const [{ filename }] = JSON.parse(
		execFileSync(
			"npm",
			[
				"pack",
				".",
				"--ignore-scripts",
				"--json",
				"--pack-destination",
				profiles,
			],
			{ cwd: join(root, "packages", "protocol"), encoding: "utf8" },
		),
	);
	const file = join(profiles, "package.json");
	const manifest = JSON.parse(readFileSync(file, "utf8"));
	manifest.dependencies["@home-pi/protocol"] = `file:./${filename}`;
	writeFileSync(file, `${JSON.stringify(manifest, null, "\t")}\n`);
}

if (import.meta.main) {
	const [context, app = "home-pi"] = process.argv.slice(2);
	if (
		!context ||
		!["home-pi", "home-pi-roam", "home-pi-roam-dev"].includes(app)
	) {
		console.error(
			"Usage: node dev/helpers/haos-app-context.ts BUILD_CONTEXT [home-pi|home-pi-roam|home-pi-roam-dev]",
		);
		process.exitCode = 2;
	} else {
		const root = fileURLToPath(new URL("../../", import.meta.url));
		if (app === "home-pi") stageHaosApp(root, context);
		else
			stageHaosRoamApp(root, context, {
				localProtocol: app === "home-pi-roam-dev",
			});
	}
}
