import type { Profile } from "@home-pi/pi-runtime";

export interface ProfileMetadata {
	id: string;
	name: string;
}

export interface ProfileSettings {
	settings: unknown;
	revision: string;
}

export class SettingsConflict extends Error {}

export interface ConfigStore {
	read(name: string): Promise<string>;
	save(name: string, value: unknown): Promise<void>;
	listProfiles(): Promise<ProfileMetadata[]>;
	getProfile(id: string): Promise<ProfileMetadata>;
	createProfile(name: string): Promise<ProfileMetadata>;
	updateProfile(id: string, name: string): Promise<ProfileMetadata>;
	deleteProfile(id: string): Promise<void>;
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
