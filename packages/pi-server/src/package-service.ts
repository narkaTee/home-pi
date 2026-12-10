import {
	type PackageAction,
	type PackageScope,
	profilePackageManager,
} from "@home-pi/pi-runtime";
import type { DirectoryConfigStore } from "./config-store.js";
import type { ProfileActivity } from "./profile-activity.js";
import type { ProfileResources } from "./profile-resources.js";

export class PackageService {
	constructor(
		private readonly store: DirectoryConfigStore,
		private readonly profiles: Pick<ProfileResources, "resolve">,
		private readonly activity: ProfileActivity,
		private readonly localRoot?: string,
	) {}

	private async manager(id: string) {
		const { cwd, profileDir } = await this.profiles.resolve(id);
		return profilePackageManager(cwd, profileDir, this.localRoot);
	}

	async listPackages(id: string) {
		return (await this.manager(id)).list();
	}

	async changePackage(
		id: string,
		action: PackageAction,
		source: string,
		revision: string | undefined,
		scope: PackageScope = "profile",
	) {
		const release = this.activity.beginPackageChange(id);
		try {
			return await this.store.withProfileSettings(id, async () => {
				await this.store.checkRevision(id, revision);
				const manager = await this.manager(id);
				await manager.change(action, source, scope);
				return {
					settings: await this.store.readProfileSettings(id),
					packages: manager.list(),
				};
			});
		} finally {
			release();
		}
	}
}
