import type { createSession } from "@home-pi/pi-runtime";
import type { DirectoryConfigStore } from "./config-store.js";
import { PackageService } from "./package-service.js";
import { ProfileActivity } from "./profile-activity.js";
import { createProfileResources } from "./profile-resources.js";
import { ProfileService } from "./profile-service.js";
import { SessionService } from "./session-service.js";

export function createPiServices(
	store: DirectoryConfigStore,
	options: {
		sharedCwd?: string;
		localPackageRoot?: string;
		sessionFactory?: typeof createSession;
	} = {},
) {
	const activity = new ProfileActivity(Boolean(options.sharedCwd));
	const resources = createProfileResources(store, options.sharedCwd);
	const sessions = new SessionService(
		resources,
		activity,
		options.sessionFactory,
	);
	return {
		sessions,
		profiles: new ProfileService(store, activity, sessions),
		packages: new PackageService(
			store,
			resources,
			activity,
			options.localPackageRoot,
		),
	};
}
