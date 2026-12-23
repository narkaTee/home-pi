import { getProfileCapabilities } from "@home-pi/pi-runtime";
import type { ConfigStore } from "./config-store/index.js";
import type { ProfileActivity } from "./profile-activity.js";

interface ProfileSessions {
	closeProfileSessions(id: string): void | Promise<void>;
	publishProfileDeleted(id: string): void;
}

export class ProfileService {
	constructor(
		private readonly store: ConfigStore,
		private readonly activity: ProfileActivity,
		private readonly sessions: ProfileSessions,
	) {}

	listProfiles() {
		return this.store.listProfiles();
	}

	getProfile(id: string) {
		return this.store.getProfile(id);
	}

	async getCapabilities(id: string) {
		const profile = await this.store.resolveProfile(id, {
			ensureWorkspace: false,
		});
		return getProfileCapabilities(profile);
	}

	createProfile(name: string) {
		return this.store.createProfile(name);
	}

	updateProfile(id: string, name: string) {
		return this.store.updateProfile(id, name);
	}

	readProfileSettings(id: string) {
		return this.store.readProfileSettings(id);
	}

	saveProfileSettings(
		id: string,
		value: unknown,
		revision: string | undefined,
	) {
		return this.store.saveProfileSettings(id, value, revision);
	}

	async deleteProfile(id: string) {
		if (id === "default") throw new Error("Cannot delete default profile");
		const release = this.activity.beginDeletion(id);
		try {
			await this.store.getProfile(id);
			await this.sessions.closeProfileSessions(id);
			await this.store.deleteProfile(id);
			this.sessions.publishProfileDeleted(id);
		} finally {
			release();
		}
	}
}
