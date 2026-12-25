import { getProfileCapabilities } from "@home-pi/pi-runtime";
import { type ConfigStore, ProfileNotFound } from "./config-store/index.js";
import type { ProfileActivity } from "./profile-activity.js";

interface ProfileSessions {
	closeProfileSessions(id: string): void | Promise<void>;
	publishProfileDeleted(id: string): void;
}

export class InvalidImageGenerationProfile extends Error {}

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

	async updateProfile(
		id: string,
		name: string,
		imageGenerationProfileId?: string | null,
	) {
		if (imageGenerationProfileId != null) {
			const current = await this.store.getProfile(id);
			if (imageGenerationProfileId === id)
				throw new InvalidImageGenerationProfile(
					"Select a different profile for image generation.",
				);
			if (current.imageGenerationProfileId !== imageGenerationProfileId) {
				const capabilities = await this.getCapabilities(
					imageGenerationProfileId,
				).catch((error: unknown) => {
					if (error instanceof ProfileNotFound) return undefined;
					throw error;
				});
				if (
					capabilities?.status !== "ready" ||
					!capabilities.capabilities.generateImage
				)
					throw new InvalidImageGenerationProfile(
						"The selected profile cannot generate images.",
					);
			}
		}
		return this.store.updateProfile(id, name, imageGenerationProfileId);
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
