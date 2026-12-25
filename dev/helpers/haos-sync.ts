import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";

/** Hash the paths and contents that the sync sends, not timestamps or owners. */
export function fingerprint(root: string, exclude?: (name: string) => boolean) {
	const hash = createHash("sha256");

	function visit(path: string, relative: string) {
		const stat = lstatSync(path);
		if (stat.isDirectory()) {
			hash.update(JSON.stringify([relative, "directory", stat.mode & 0o777]));
			for (const name of readdirSync(path).sort()) {
				if (!exclude?.(name)) visit(join(path, name), join(relative, name));
			}
		} else if (stat.isSymbolicLink()) {
			hash.update(JSON.stringify([relative, "symlink", readlinkSync(path)]));
		} else if (stat.isFile()) {
			const data = readFileSync(path);
			hash.update(
				JSON.stringify([relative, "file", stat.mode & 0o777, data.length]),
			);
			hash.update(data);
		} else {
			throw new Error(`Unsupported sync input: ${relative}`);
		}
	}

	visit(root, "");
	return hash.digest("hex");
}

export function installedApp(response: string, slug = "local_home_pi") {
	const { result, data } = JSON.parse(response);
	const apps = data?.apps ?? data?.addons;
	if (result !== "ok" || !Array.isArray(apps))
		throw new Error("Cannot determine installed HAOS apps");
	const app = apps.find((entry) => entry.slug === slug);
	if (!app) return "missing";
	if (
		typeof app.version !== "string" ||
		typeof app.version_latest !== "string" ||
		typeof app.state !== "string"
	)
		throw new Error("Cannot determine Home Pi app state");
	return [
		app.state === "started" ? "started" : "stopped",
		app.version !== app.version_latest ? "update" : "current",
	].join(" ");
}

if (import.meta.main) {
	const [, , command, root] = process.argv;
	switch (command) {
		case "app":
			console.log(fingerprint(root), fingerprint(join(root, "config.yaml")));
			break;
		case "integration":
			console.log(fingerprint(root, (name) => name === "__pycache__"));
			break;
		case "installed-app":
			console.log(installedApp(readFileSync(0, "utf8"), root));
			break;
		default:
			throw new Error("Expected app, integration, or installed-app");
	}
}
