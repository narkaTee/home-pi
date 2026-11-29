import { randomUUID } from "node:crypto";
import {
	mkdir,
	readdir,
	readFile,
	rename,
	rm,
	unlink,
	writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import type { ConfigStore } from "./index.js";

export interface ProfileMetadata {
	id: string;
	name: string;
}

export class DirectoryConfigStore implements ConfigStore {
	constructor(readonly dir: string) {}
	get sharedDir() {
		return join(this.dir, "shared");
	}
	profileDir(id: string) {
		if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id))
			throw new Error("Invalid profile ID");
		return join(this.dir, "profiles", id);
	}
	async init() {
		await mkdir(this.sharedDir, { recursive: true, mode: 0o700 });
		await mkdir(join(this.dir, "profiles"), { recursive: true, mode: 0o700 });
		try {
			await this.createProfile("Default", "default");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		}
	}
	async createProfile(
		name: string,
		id: string = randomUUID(),
	): Promise<ProfileMetadata> {
		if (typeof name !== "string" || !name.trim())
			throw new Error("Profile name required");
		const dir = this.profileDir(id);
		await mkdir(dir, { mode: 0o700 });
		try {
			const profile = { id, name: name.trim() };
			await writeFile(
				join(dir, "profile.json"),
				`${JSON.stringify(profile, null, 2)}\n`,
				{ mode: 0o600 },
			);
			await writeFile(
				join(dir, "settings.json"),
				'{\n  "defaultTools": []\n}\n',
				{ mode: 0o600 },
			);
			return profile;
		} catch (error) {
			await rm(dir, { recursive: true, force: true });
			throw error;
		}
	}
	async getProfile(id: string): Promise<ProfileMetadata> {
		const profile = JSON.parse(
			await readFile(join(this.profileDir(id), "profile.json"), "utf8"),
		);
		if (
			profile.id !== id ||
			typeof profile.name !== "string" ||
			!profile.name.trim()
		)
			throw new Error("Invalid profile metadata");
		return { id, name: profile.name };
	}
	async listProfiles(): Promise<ProfileMetadata[]> {
		const entries = await readdir(join(this.dir, "profiles"), {
			withFileTypes: true,
		});
		return Promise.all(
			entries
				.filter((entry) => entry.isDirectory())
				.map((entry) => this.getProfile(entry.name)),
		);
	}
	async updateProfile(id: string, name: string): Promise<ProfileMetadata> {
		await this.getProfile(id);
		if (typeof name !== "string" || !name.trim())
			throw new Error("Profile name required");
		const profile = { id, name: name.trim() };
		await this.writeJson(join(this.profileDir(id), "profile.json"), profile);
		return profile;
	}
	async readProfileSettings(id: string) {
		await this.getProfile(id);
		return JSON.parse(
			await readFile(join(this.profileDir(id), "settings.json"), "utf8"),
		);
	}
	async saveProfileSettings(id: string, settings: unknown) {
		await this.getProfile(id);
		await this.writeJson(join(this.profileDir(id), "settings.json"), settings);
	}
	async deleteProfile(id: string) {
		if (id === "default") throw new Error("Cannot delete default profile");
		await this.getProfile(id);
		await rm(this.profileDir(id), { recursive: true });
	}
	private path(name: string) {
		if (name === "shared-settings.json")
			return join(this.sharedDir, "settings.json");
		if (name === "auth.json" || name === "models.json")
			return join(this.sharedDir, name);
		if (name === "settings.json") return join(this.profileDir("default"), name);
		throw new Error("Unknown configuration file");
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
		await this.writeJson(this.path(name), value);
	}
	private async writeJson(path: string, value: unknown) {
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
