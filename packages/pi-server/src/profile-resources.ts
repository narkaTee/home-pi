import { mkdir } from "node:fs/promises";
import type { Profile } from "@home-pi/pi-runtime";
import type { DirectoryConfigStore } from "./config-store.js";

export interface ProfileResources {
	resolve(
		id: string,
		options?: { ensureWorkspace?: boolean },
	): Promise<Profile>;
}

export function createProfileResources(
	store: DirectoryConfigStore,
	sharedCwd?: string,
): ProfileResources {
	return {
		async resolve(id, { ensureWorkspace = true } = {}) {
			await store.getProfile(id);
			const profileDir = store.profileDir(id);
			const cwd = sharedCwd || store.workspaceDir(id);
			if (ensureWorkspace && !sharedCwd) {
				// Profiles created before private workspaces may not have this directory yet.
				await mkdir(cwd, { mode: 0o700 }).catch(
					(error: NodeJS.ErrnoException) => {
						if (error.code !== "EEXIST") throw error;
					},
				);
			}
			return { profileDir, cwd, sharedDir: store.sharedDir };
		},
	};
}
