import { timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import type { AccessPolicy, ResolvedAccessPolicy } from "./access-policy.js";
import type { ConfigStore } from "./config-store/index.js";
import {
	registerEnvironmentRoutes,
	type ServerEnvironment,
} from "./environment.js";
import { createLogger, type Logger, registerHttpLogging } from "./logging.js";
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
import { registerToolBridgeSettingsRoutes } from "./routes-tool-bridge-settings.js";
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
	type ToolBridgeSettings,
} from "./config-store/index.js";
export { ServerEnvironment } from "./environment.js";
export {
	type ConfigurableLogger,
	createLogger,
	DEFAULT_LOG_LEVEL,
	isLogLevel,
	type Logger,
	type LogLevel,
} from "./logging.js";
export { TOOL_BRIDGE_PATH } from "./routes-tool-bridge-settings.js";
export { createPiServices } from "./services.js";
export { closeOnSignals } from "./shutdown.js";

export const CONNECTION_PATH = "/api/connection";

function matchesToolBridgeToken(
	authorization: string | undefined,
	token: string,
) {
	if (typeof authorization !== "string") return false;
	const actual = Buffer.from(authorization);
	const expected = Buffer.from(`Bearer ${token}`);
	return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function createServer({
	store,
	access: policy,
	profiles,
	packages,
	sessions,
	environment,
	toolBridge,
	logger = createLogger(),
}: {
	store: ConfigStore;
	access: AccessPolicy;
	environment?: ServerEnvironment;
	logger?: Logger;
	toolBridge?: false | "external";
	profiles?: ProfileRoutesService;
	packages?: PackageRoutesService;
	sessions?: SessionSocketService & Pick<SessionService, "close">;
}) {
	const credential =
		toolBridge === undefined
			? await store.loadToolBridgeCredential?.()
			: undefined;
	const access: ResolvedAccessPolicy = {
		allowRequest: policy.allowRequest.bind(policy),
		authorize: policy.authorize.bind(policy),
		authorizeWebSocket: policy.authorizeWebSocket?.bind(policy),
		async allowToolBridge(req) {
			if (toolBridge === false) return false;
			const verifyToken = () =>
				credential !== undefined &&
				matchesToolBridgeToken(req.headers.authorization, credential.token);
			return policy.allowToolBridge
				? (await policy.allowToolBridge(req, { verifyToken })) === true
				: verifyToken();
		},
	};

	const app = Fastify({ bodyLimit: 1024 * 1024, logger: false });
	registerHttpLogging(app, logger, CONNECTION_PATH);

	app.addHook("onRequest", async (req, reply) => {
		reply
			.header("Cache-Control", "no-store")
			.header("X-Content-Type-Options", "nosniff");
		if (!(await access.allowRequest(req)))
			return reply.code(403).send({ error: "Forbidden" });
	});

	if (sessions) {
		app.get(CONNECTION_PATH, { exposeHeadRoute: false }, async (req, reply) => {
			reply.header("X-Home-Pi-Session-Protocol", "1");
			if (req.headers.authorization !== undefined) {
				if (!(await access.allowToolBridge(req))) return reply.code(403).send();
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
	if (credential) registerToolBridgeSettingsRoutes(app, credential, access);

	return app;
}
