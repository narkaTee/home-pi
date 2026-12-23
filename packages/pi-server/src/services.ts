import type { createSession, generateProfileImage } from "@home-pi/pi-runtime";
import type { ConfigStore } from "./config-store/index.js";
import { PackageService } from "./package-service.js";
import { ProfileActivity } from "./profile-activity.js";
import { ProfileService } from "./profile-service.js";
import { SessionService } from "./session-service.js";

export function createPiServices(
	store: ConfigStore,
	options: {
		localPackageRoot?: string;
		sessionFactory?: typeof createSession;
		imageGenerator?: typeof generateProfileImage;
	} = {},
) {
	const activity = new ProfileActivity();
	const sessions = new SessionService(
		store,
		activity,
		options.sessionFactory,
		options.imageGenerator,
	);
	return {
		sessions,
		profiles: new ProfileService(store, activity, sessions),
		packages: new PackageService(store, activity, options.localPackageRoot),
	};
}
