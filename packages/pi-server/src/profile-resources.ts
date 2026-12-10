import { mkdir } from "node:fs/promises";
import type { RuntimeResources } from "@home-pi/pi-runtime";
import type { DirectoryConfigStore } from "./config-store.js";

export interface ProfileResources {
	directory(id: string): Promise<string>;
	resolve(id: string): Promise<RuntimeResources>;
}

export function createProfileResources(
	store: DirectoryConfigStore,
	sharedCwd?: string,
): ProfileResources {
	async function directory(id: string) {
		await store.getProfile(id);
		return store.profileDir(id);
	}
	return {
		directory,
		async resolve(id) {
			const profileDir = await directory(id);
			const cwd = sharedCwd || store.workspaceDir(id);
			if (!sharedCwd) {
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
