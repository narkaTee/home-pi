import { type PackageAction, profilePackageManager } from "@home-pi/pi-runtime";
import type { ProfileActivity } from "./profile-activity.js";
import type { ProfileResources } from "./profile-resources.js";

export class PackageService {
	constructor(
		private readonly profiles: ProfileResources,
		private readonly activity: ProfileActivity,
		private readonly localRoot?: string,
	) {}

	private async manager(id: string) {
		const profile = await this.profiles.resolve(id);
		return profilePackageManager(profile, this.localRoot);
	}

	async listPackages(id: string) {
		return (await this.manager(id)).list();
	}

	async changePackage(id: string, action: PackageAction, source: string) {
		const release = this.activity.beginPackageChange(id);
		try {
			const manager = await this.manager(id);
			// Pi updates matching packages across both scopes without editing declarations.
			await manager.change(action, source, "workspace");
			return { packages: manager.list() };
		} finally {
			release();
		}
	}
}
