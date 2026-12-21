import { resolve } from "node:path";
import staticFiles from "@fastify/static";
import Fastify from "fastify";
import type { AccessPolicy } from "./access-policy.js";
import type { ConfigStore } from "./config-store/index.js";
import { registerFileRoutes } from "./routes-files.js";
import {
	type PackageRoutesService,
	registerPackageRoutes,
} from "./routes-packages.js";
import {
	type ProfileRoutesService,
	registerProfileRoutes,
} from "./routes-profiles.js";
import {
	registerSessionRoutes,
	type SessionSocketService,
} from "./routes-sessions.js";
import type { SessionService } from "./session-service.js";

export type { AccessPolicy, Operation } from "./access-policy.js";
export { DirectoryConfigStore } from "./config-store/directory.js";
export {
	type ConfigStore,
	InvalidProfileId,
	type ProfileMetadata,
	ProfileNotFound,
	type ProfileSettings,
	SettingsConflict,
} from "./config-store/index.js";
export { createPiServices } from "./services.js";
export { closeOnSignals } from "./shutdown.js";

export async function createServer({
	store,
	publicDir,
	access,
	profiles,
	packages,
	sessions,
}: {
	store: ConfigStore;
	publicDir: string;
	access: AccessPolicy;
	profiles?: ProfileRoutesService;
	packages?: PackageRoutesService;
	sessions?: SessionSocketService & Pick<SessionService, "close">;
}) {
	const app = Fastify({ bodyLimit: 1024 * 1024, logger: false });

	app.addHook("onRequest", async (req, reply) => {
		reply
			.header("Cache-Control", "no-store")
			.header("X-Content-Type-Options", "nosniff");
		if (!(await access.allowRequest(req)))
			return reply.code(403).send({ error: "Forbidden" });
	});

	if (sessions) {
		await registerSessionRoutes(app, sessions, access);
		app.addHook("onClose", async () => {
			await sessions.close();
		});
	}
	if (profiles) registerProfileRoutes(app, { profiles, access });
	if (profiles || packages) registerPackageRoutes(app, { packages, access });
	registerFileRoutes(app, { store, access });

	await app.register(staticFiles, { root: resolve(publicDir), prefix: "/" });
	return app;
}
