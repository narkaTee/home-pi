import Fastify from "fastify";
import type { AccessPolicy } from "./access-policy.js";
import type { ConfigStore } from "./config-store/index.js";
import {
	registerEnvironmentRoutes,
	type ServerEnvironment,
} from "./environment.js";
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
export { ServerEnvironment } from "./environment.js";
export { createPiServices } from "./services.js";
export { closeOnSignals } from "./shutdown.js";

export const CONNECTION_PATH = "/api/connection";

export async function createServer({
	store,
	access,
	profiles,
	packages,
	sessions,
	environment,
}: {
	store: ConfigStore;
	access: AccessPolicy;
	environment?: ServerEnvironment;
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
		app.get(CONNECTION_PATH, { exposeHeadRoute: false }, (req, reply) => {
			reply.header("X-Home-Pi-Session-Protocol", "1");
			if (req.headers.authorization !== undefined) {
				if (access.authorizeTurnTools?.(req) !== true)
					return reply.code(403).send();
				reply.header("X-Home-Pi-Assist-Bridge", "verified");
			}
			return reply.code(204).send();
		});
		await registerSessionRoutes(app, sessions, access);
		app.addHook("onClose", async () => {
			await sessions.close();
		});
	}
	if (profiles) registerProfileRoutes(app, { profiles, access });
	if (profiles || packages) registerPackageRoutes(app, { packages, access });
	registerFileRoutes(app, { store, access });
	if (environment) registerEnvironmentRoutes(app, environment, access);

	return app;
}
