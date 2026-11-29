import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ConfigStore } from "./index.js";

const allowed = new Set([
	"auth.json",
	"models.json",
	"settings.json",
	"profile.json",
]);

export class DirectoryConfigStore implements ConfigStore {
	constructor(readonly dir: string) {}

	async init() {
		await mkdir(this.dir, { recursive: true, mode: 0o700 });
	}

	private path(name: string) {
		if (!allowed.has(name)) throw new Error("Unknown configuration file");
		return join(this.dir, name);
	}

	async read(name: string): Promise<string> {
		try {
			return await readFile(this.path(name), "utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return "{}";
			throw error;
		}
	}

	async save(name: string, value: unknown) {
		const path = this.path(name);

		if (!value || typeof value !== "object" || Array.isArray(value))
			throw new Error("Expected a JSON object");

		const temp = `${path}.${randomUUID()}.tmp`;

		try {
			await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, {
				mode: 0o600,
				flag: "wx",
			});
			await rename(temp, path);
		} finally {
			await unlink(temp).catch(() => {});
		}
	}
}
