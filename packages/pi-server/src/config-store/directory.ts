import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	type ConfigStore,
	InvalidProfileId,
	type ProfileMetadata,
	ProfileNotFound,
	type ProfileSettings,
	SettingsConflict,
} from "./index.js";
import { replacePrivateFile } from "./private-file.js";
import { ToolBridgeCredential } from "./tool-bridge-credential.js";

function settingsRevision(settings: unknown) {
	return `"${createHash("sha256").update(JSON.stringify(settings)).digest("hex")}"`;
}

export class DirectoryConfigStore implements ConfigStore {
	private readonly settingsWrites = new Map<string, Promise<void>>();
	private async withProfileSettings<T>(
		id: string,
		operation: () => Promise<T>,
	): Promise<T> {
		const previous = this.settingsWrites.get(id) ?? Promise.resolve();
		const result = previous.then(operation);
		const done = result.then(
			() => {},
			() => {},
		);
		this.settingsWrites.set(id, done);
		try {
			return await result;
		} finally {
			if (this.settingsWrites.get(id) === done) this.settingsWrites.delete(id);
		}
	}
	constructor(
		readonly dir: string,
		private readonly defaultProfiles: readonly ProfileMetadata[] = [
			{ id: "default", name: "Default" },
		],
	) {}
	get defaultProfileId() {
		return this.defaultProfiles[0]?.id;
	}
	loadToolBridgeCredential() {
		return ToolBridgeCredential.load(this.dir);
	}
	get sharedDir() {
		return join(this.dir, "shared");
	}
	profileDir(id: string) {
		if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id))
			throw new InvalidProfileId();
		return join(this.dir, "profiles", id);
	}
	workspaceDir(id: string) {
		return join(this.profileDir(id), "workspace");
	}
	async resolveProfile(id: string, { ensureWorkspace = true } = {}) {
		await this.getProfile(id);
		const cwd = this.workspaceDir(id);
		if (ensureWorkspace) {
			// Profiles created before private workspaces may not have this directory yet.
			await mkdir(cwd, { mode: 0o700 }).catch(
				(error: NodeJS.ErrnoException) => {
					if (error.code !== "EEXIST") throw error;
				},
			);
		}
		return { profileDir: this.profileDir(id), cwd, sharedDir: this.sharedDir };
	}
	async init() {
		await mkdir(this.sharedDir, { recursive: true, mode: 0o700 });
		await mkdir(join(this.dir, "profiles"), { recursive: true, mode: 0o700 });
		for (const { id, name } of this.defaultProfiles) {
			try {
				await this.createProfile(name, id);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			}
			await mkdir(this.workspaceDir(id), { recursive: true, mode: 0o700 });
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
			await mkdir(this.workspaceDir(id), { mode: 0o700 });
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
		const file = join(this.profileDir(id), "profile.json");
		const content = await readFile(file, "utf8").catch(
			(error: NodeJS.ErrnoException) => {
				if (error.code === "ENOENT")
					throw new ProfileNotFound({ cause: error });
				throw error;
			},
		);
		const profile = JSON.parse(content);
		if (
			profile.id !== id ||
			typeof profile.name !== "string" ||
			!profile.name.trim()
		)
			throw new Error("Invalid profile metadata");
		const { imageGenerationProfileId } = profile;
		if (imageGenerationProfileId !== undefined) {
			if (typeof imageGenerationProfileId !== "string")
				throw new Error("Invalid image generation profile ID");
			this.profileDir(imageGenerationProfileId);
			return { id, name: profile.name, imageGenerationProfileId };
		}
		return { id, name: profile.name };
	}
	async listProfiles(): Promise<ProfileMetadata[]> {
		const entries = await readdir(join(this.dir, "profiles"), {
			withFileTypes: true,
		});
		const profiles = await Promise.all(
			entries
				.filter((entry) => entry.isDirectory())
				.map((entry) => this.getProfile(entry.name)),
		);
		const order = new Map(
			this.defaultProfiles.map(({ id }, index) => [id, index]),
		);
		return profiles.sort(
			(a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity),
		);
	}
	async updateProfile(
		id: string,
		name: string,
		imageGenerationProfileId?: string | null,
	): Promise<ProfileMetadata> {
		const current = await this.getProfile(id);
		if (typeof name !== "string" || !name.trim())
			throw new Error("Profile name required");
		const profile: ProfileMetadata = { id, name: name.trim() };
		const target =
			imageGenerationProfileId === undefined
				? current.imageGenerationProfileId
				: imageGenerationProfileId;
		if (target !== undefined && target !== null) {
			this.profileDir(target);
			profile.imageGenerationProfileId = target;
		}
		await this.writeJson(join(this.profileDir(id), "profile.json"), profile);
		return profile;
	}
	async readProfileSettings(id: string): Promise<ProfileSettings> {
		await this.getProfile(id);
		const settings: unknown = JSON.parse(
			await readFile(join(this.profileDir(id), "settings.json"), "utf8"),
		);
		return { settings, revision: settingsRevision(settings) };
	}
	async saveProfileSettings(
		id: string,
		settings: unknown,
		revision: string | undefined,
	) {
		return this.withProfileSettings(id, async () => {
			const current = await this.readProfileSettings(id);
			if (current.revision !== revision)
				throw new SettingsConflict(
					"Profile settings changed. Reload before saving.",
				);
			await this.writeJson(
				join(this.profileDir(id), "settings.json"),
				settings,
			);
			return settingsRevision(settings);
		});
	}
	async deleteProfile(id: string) {
		if (id === "default") throw new Error("Cannot delete default profile");
		await this.withProfileSettings(id, async () => {
			await this.getProfile(id);
			await rm(this.profileDir(id), { recursive: true });
		});
	}
	private path(name: string) {
		if (name === "shared-settings.json")
			return join(this.sharedDir, "settings.json");
		if (name === "auth.json" || name === "models.json")
			return join(this.sharedDir, name);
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
		await replacePrivateFile(path, `${JSON.stringify(value, null, 2)}\n`);
	}
}
