import { randomBytes } from "node:crypto";
import { link, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { ToolBridgeSettings } from "./index.js";
import { replacePrivateFile, withPrivateStagedFile } from "./private-file.js";

const hasCode = (error: unknown, code: string) =>
	(error as NodeJS.ErrnoException).code === code;

async function readToken(path: string) {
	let value: string;
	try {
		value = (await readFile(path, "utf8")).trim();
	} catch (error) {
		if (hasCode(error, "ENOENT")) return;
		throw error;
	}
	if (!value) throw new Error("Stored tool bridge token is empty.");
	return value;
}

async function loadToken(path: string) {
	const existing = await readToken(path);
	if (existing) return existing;

	const token = randomBytes(32).toString("base64url");
	return withPrivateStagedFile(path, `${token}\n`, async (temp) => {
		try {
			// Publish only a complete file, without replacing an existing token.
			await link(temp, path);
		} catch (error) {
			if (!hasCode(error, "EEXIST")) throw error;
			const current = await readToken(path);
			if (!current) throw error;
			return current;
		}
		return token;
	});
}

export class ToolBridgeCredential implements ToolBridgeSettings {
	#writes: Promise<void> = Promise.resolve();
	#token: string;

	private constructor(
		private readonly path: string,
		token: string,
	) {
		this.#token = token;
	}

	static async load(dataDir: string) {
		const path = join(dataDir, "assist-bridge-token");
		return new ToolBridgeCredential(path, await loadToken(path));
	}

	get token() {
		return this.#token;
	}

	rotate() {
		const task = this.#writes.then(async () => {
			const token = randomBytes(32).toString("base64url");
			await replacePrivateFile(this.path, `${token}\n`);
			this.#token = token;
		});
		this.#writes = task.catch(() => {});
		return task;
	}
}
