import { execFileSync } from "node:child_process";
import {
	chmodSync,
	copyFileSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const sharedFiles = ["auth.json", "models.json", "settings.json"];
const profileFiles = [
	"profile.json",
	"settings.json",
	"AGENTS.md",
	"SYSTEM.md",
	"APPEND_SYSTEM.md",
];
const profileDirectories = [
	"extensions",
	"prompts",
	"skills",
	"themes",
	"workspace",
];
const profileId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

function stat(path: string) {
	return lstatSync(path, { throwIfNoEntry: false });
}

function requireSeparateDestination(source: string, destination: string) {
	const path = relative(source, destination);
	if (
		!path ||
		(!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`))
	)
		throw new Error(
			"Configuration source must be separate from the destination directory.",
		);
}

function copyFile(source: string, target: string, executable = false) {
	const info = stat(source);
	if (!info) return;
	if (!info.isFile())
		throw new Error(`Not a regular configuration file: ${source}`);
	mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
	copyFileSync(source, target);
	chmodSync(target, executable && info.mode & 0o111 ? 0o700 : 0o600);
}

function copyTree(source: string, target: string) {
	const info = stat(source);
	if (!info) return;
	if (!info.isDirectory())
		throw new Error(`Not a regular configuration directory: ${source}`);
	mkdirSync(target, { recursive: true, mode: 0o700 });
	for (const entry of readdirSync(source, { withFileTypes: true })) {
		if (entry.name === ".git" || entry.name === "node_modules") continue;
		const from = join(source, entry.name);
		const to = join(target, entry.name);
		if (entry.isDirectory()) copyTree(from, to);
		else copyFile(from, to, true);
	}
}

function validateProfile(source: string, id: string) {
	const path = join(source, "profile.json");
	if (!stat(path)?.isFile()) throw new Error(`Missing regular file: ${path}`);
	let metadata: unknown;
	try {
		metadata = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		throw new Error(`Could not read profile metadata: ${path}`);
	}
	if (
		!metadata ||
		typeof metadata !== "object" ||
		!("id" in metadata) ||
		metadata.id !== id ||
		!("name" in metadata) ||
		typeof metadata.name !== "string" ||
		!metadata.name.trim()
	)
		throw new Error(`Expected profile ID ${id} and a nonempty name in ${path}`);
}

function stageConfig(source: string, target: string) {
	const shared = join(source, "shared");
	const sharedInfo = stat(shared);
	if (sharedInfo && !sharedInfo.isDirectory())
		throw new Error(`Not a regular configuration directory: ${shared}`);
	for (const name of sharedFiles)
		copyFile(join(shared, name), join(target, "shared", name));

	const profiles = join(source, "profiles");
	const profilesInfo = stat(profiles);
	if (!profilesInfo) return;
	if (!profilesInfo.isDirectory())
		throw new Error(`Not a regular configuration directory: ${profiles}`);
	for (const entry of readdirSync(profiles, { withFileTypes: true })) {
		const id = entry.name;
		if (id.startsWith(".")) continue;
		if (!entry.isDirectory() || !profileId.test(id))
			throw new Error(`Invalid profile directory: ${id}`);
		const from = join(profiles, id);
		const to = join(target, "profiles", id);
		validateProfile(from, id);
		for (const name of profileFiles) copyFile(join(from, name), join(to, name));
		for (const name of profileDirectories)
			copyTree(join(from, name), join(to, name));
	}
}

/** Write a deployable bundle to a new directory without modifying runtime data. */
export function prepareConfig(source: string, stage: string) {
	const root = stat(source) ? realpathSync(source) : undefined;
	const target = join(realpathSync(dirname(stage)), basename(stage));
	if (root) {
		if (!stat(root)?.isDirectory())
			throw new Error(`Not a configuration directory: ${source}`);
		requireSeparateDestination(root, target);
	}
	mkdirSync(target, { mode: 0o700 });
	try {
		if (root) stageConfig(root, target);
	} catch (error) {
		rmSync(target, { recursive: true, force: true });
		throw error;
	}
}

export function syncLocalConfig(source: string, destination: string) {
	if (!stat(source)) return;
	requireSeparateDestination(realpathSync(source), realpathSync(destination));
	const temp = mkdtempSync(join(tmpdir(), "home-pi-config-"));
	try {
		const stage = join(temp, "config");
		prepareConfig(source, stage);
		execFileSync(
			"sh",
			[
				fileURLToPath(new URL("./sync-config", import.meta.url)),
				stage,
				destination,
			],
			{ stdio: "inherit" },
		);
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	const [command, source, destination] = process.argv.slice(2);
	try {
		if (!source || !destination || (command !== "stage" && command !== "sync"))
			throw new Error(
				"Usage: node dev/helpers/prepare-config.ts {stage|sync} SOURCE DESTINATION",
			);
		if (command === "stage") prepareConfig(source, destination);
		else syncLocalConfig(source, destination);
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exitCode = 1;
	}
}
