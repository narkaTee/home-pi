import type { Profile } from "@home-pi/pi-runtime";
import type { ConfigStore } from "./config-store/index.js";

export interface ProfileResources {
	resolve(
		id: string,
		options?: { ensureWorkspace?: boolean },
	): Promise<Profile>;
}

export function createProfileResources(
	store: ConfigStore,
	sharedCwd?: string,
): ProfileResources {
	return {
		async resolve(id, { ensureWorkspace = true } = {}) {
			const profile = await store.resolveProfile(id, {
				ensureWorkspace: ensureWorkspace && !sharedCwd,
			});
			return sharedCwd ? { ...profile, cwd: sharedCwd } : profile;
		},
	};
}
