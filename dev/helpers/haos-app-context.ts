import { cpSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Assemble the source tree expected by Supervisor's local add-on build. */
export function stageHaosApp(root: string, context: string) {
	for (const name of ["package.json", "package-lock.json", ".dockerignore"])
		cpSync(join(root, name), join(context, name));
	for (const name of ["Dockerfile", "config.yaml"])
		cpSync(join(root, "apps", "home-pi", name), join(context, name));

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
}

if (import.meta.main) {
	const context = process.argv[2];
	if (!context) {
		console.error("Usage: node dev/helpers/haos-app-context.ts BUILD_CONTEXT");
		process.exitCode = 2;
	} else {
		const root = fileURLToPath(new URL("../../", import.meta.url));
		stageHaosApp(root, context);
	}
}
