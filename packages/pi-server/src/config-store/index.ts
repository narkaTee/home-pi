import type { Profile } from "@home-pi/pi-runtime";

export interface ProfileMetadata {
	id: string;
	name: string;
	imageGenerationProfileId?: string;
}

export interface ProfileSettings {
	settings: unknown;
	revision: string;
}

export class SettingsConflict extends Error {}

export class InvalidProfileId extends Error {
	constructor() {
		super("Invalid profile ID");
	}
}

export class ProfileNotFound extends Error {
	constructor(options?: ErrorOptions) {
		super("Profile not found", options);
	}
}

export interface ToolBridgeSettings {
	readonly token: string;
	rotate(): Promise<void>;
}

export interface ConfigStore {
	readonly defaultProfileId?: string;
	/** Optional private storage, not exposed by the configuration file routes. */
	loadToolBridgeCredential?(): Promise<ToolBridgeSettings>;
	read(name: string): Promise<string>;
	save(name: string, value: unknown): Promise<void>;
	listProfiles(): Promise<ProfileMetadata[]>;
	getProfile(id: string): Promise<ProfileMetadata>;
	createProfile(name: string): Promise<ProfileMetadata>;
	updateProfile(
		id: string,
		name: string,
		imageGenerationProfileId?: string | null,
	): Promise<ProfileMetadata>;
	deleteProfile(id: string): Promise<void>;
	/** Resolve Pi's directories. Throws InvalidProfileId or ProfileNotFound as appropriate. */
	resolveProfile(
		id: string,
		options?: { ensureWorkspace?: boolean },
	): Promise<Profile>;
	readProfileSettings(id: string): Promise<ProfileSettings>;
	/** Atomically check the revision and save settings. Return the new revision. */
	saveProfileSettings(
		id: string,
		value: unknown,
		revision: string | undefined,
	): Promise<string>;
}
