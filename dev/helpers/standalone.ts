import { spawnSync } from "node:child_process";
import {
	closeSync,
	lstatSync,
	mkdirSync,
	openSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { constants } from "node:os";
import {
	basename,
	dirname,
	isAbsolute,
	join,
	relative,
	resolve,
	sep,
} from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { syncLocalConfig } from "./prepare-config.ts";

const root = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
const defaultConfig = join(root, ".local", "configs");
const config = resolve(process.env.HOME_PI_CONFIG_DIR || defaultConfig);
const dataDir = resolve(
	process.env.HOME_PI_STANDALONE_DATA || join(root, ".local", "standalone"),
);
const port = process.env.HOME_PI_STANDALONE_PORT || "8099";
const name = process.env.HOME_PI_STANDALONE_NAME || "home-pi-standalone";
const image = process.env.HOME_PI_STANDALONE_IMAGE || "home-pi-standalone:dev";
const marker = ".home-pi-standalone-data";

function canonical(path: string): string {
	return lstatSync(path, { throwIfNoEntry: false })
		? realpathSync(path)
		: join(canonical(dirname(path)), basename(path));
}

function contains(parent: string, child: string) {
	const path = relative(parent, child);
	return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
}

function safeDataDir() {
	const data = canonical(dataDir);
	if (
		contains(data, root) ||
		[config, defaultConfig].some((source) => {
			const path = canonical(source);
			return contains(data, path) || contains(path, data);
		})
	)
		throw new Error(
			`Standalone data must be separate from the repository root and configuration: ${dataDir}`,
		);
	return data;
}

class PodmanError extends Error {
	readonly status: number;

	constructor(args: string[], status: number) {
		super(`Podman ${args[0]} exited with status ${status}.`);
		this.status = status;
	}
}

function podman(args: string[], { quiet = false, allowMissing = false } = {}) {
	const result = spawnSync("podman", args, {
		stdio: ["inherit", quiet ? "ignore" : "inherit", "inherit"],
	});
	if (result.error) throw result.error;
	if (result.status === 0) return true;
	if (allowMissing && result.status === 1) return false;
	throw new PodmanError(
		args,
		result.status ??
			(result.signal ? 128 + constants.signals[result.signal] : 1),
	);
}

function stop() {
	if (podman(["container", "exists", name], { allowMissing: true }))
		podman(["rm", "-f", name], { quiet: true });
}

function up() {
	const data = safeDataDir();
	mkdirSync(data, { recursive: true, mode: 0o700 });
	syncLocalConfig(config, data);
	// The marker only identifies initialized standalone data; never truncate it.
	const markerPath = join(data, marker);
	if (!lstatSync(markerPath, { throwIfNoEntry: false }))
		closeSync(openSync(markerPath, "wx", 0o600));
	podman([
		"build",
		"-f",
		join(root, "apps", "pi-server", "Dockerfile"),
		"-t",
		image,
		root,
	]);
	stop();
	const env = process.env.BRAVE_SEARCH_API_KEY
		? ["--env", "BRAVE_SEARCH_API_KEY"]
		: [];
	podman(
		[
			"run",
			"-d",
			"--name",
			name,
			"-p",
			`127.0.0.1:${port}:8099`,
			...env,
			"-v",
			`${data}:/data:Z`,
			image,
		],
		{ quiet: true },
	);
	console.log(`Standalone server: http://127.0.0.1:${port}/\nData: ${data}`);
}

async function reset() {
	const data = safeDataDir();
	if (!lstatSync(join(data, marker), { throwIfNoEntry: false })?.isFile())
		throw new Error(
			`Refusing to reset an uninitialized data directory: ${dataDir}`,
		);
	process.stdout.write(
		`Reset removes all development profiles and the copied credentials in ${data}. Continue? [y/N] `,
	);
	const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
	try {
		for await (const answer of lines) {
			if (/^[yY]$/.test(answer)) {
				stop();
				rmSync(data, { recursive: true, force: true });
			}
			break;
		}
	} finally {
		lines.close();
	}
}

try {
	switch (process.argv[2]) {
		case "up":
			up();
			break;
		case "stop":
			stop();
			break;
		case "status":
			podman(["ps", "-a", "--filter", `name=^${name}$`]);
			break;
		case "logs":
			podman(["logs", "-f", name]);
			break;
		case "reset":
			await reset();
			break;
		default:
			console.error("Usage: dev/standalone {up|stop|logs|status|reset}");
			process.exitCode = 2;
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = error instanceof PodmanError ? error.status : 1;
}
