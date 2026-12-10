import { type DirectoryConfigStore, settingsRevision } from "./config-store.js";
import type { ProfileActivity } from "./profile-activity.js";

interface ProfileSessions {
	closeProfileSessions(id: string): void | Promise<void>;
	publishProfileDeleted(id: string): void;
}

export class ProfileService {
	constructor(
		private readonly store: DirectoryConfigStore,
		private readonly activity: ProfileActivity,
		private readonly sessions: ProfileSessions,
	) {}

	listProfiles() {
		return this.store.listProfiles();
	}

	getProfile(id: string) {
		return this.store.getProfile(id);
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
		return this.store.withProfileSettings(id, async () => {
			await this.store.checkRevision(id, revision);
			await this.store.saveProfileSettings(id, value);
			return settingsRevision(value);
		});
	}

	async deleteProfile(id: string) {
		if (id === "default") throw new Error("Cannot delete default profile");
		const release = this.activity.beginDeletion(id);
		try {
			await this.store.getProfile(id);
			await this.sessions.closeProfileSessions(id);
			await this.store.withProfileSettings(id, () =>
				this.store.deleteProfile(id),
			);
			this.sessions.publishProfileDeleted(id);
		} finally {
			release();
		}
	}
}
