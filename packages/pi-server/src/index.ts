import { resolve } from "node:path";
import staticFiles from "@fastify/static";
import { PackageRequestError } from "@home-pi/pi-runtime";
import { SettingsConflict, settingsRevision } from "./config-store.js";
import type { PackageService } from "./package-service.js";
import { ProfileBusyError } from "./profile-activity.js";
import type { ProfileService } from "./profile-service.js";
import type { SessionService } from "./session-service.js";
import {
	registerSessionSocket,
	type SessionSocketService,
} from "./session-websocket.js";

export { DirectoryConfigStore } from "./config-store.js";
export { createPiServices } from "./services.js";
export { closeOnSignals } from "./shutdown.js";

import Fastify from "fastify";

export interface ConfigStore {
	read(name: string): Promise<string>;
	save(name: string, value: unknown): Promise<void>;
}

export type Operation =
	| "session:list"
	| "session:observe"
	| "session:create"
	| "session:delete"
	| "session:control"
	| "configuration:read"
	| "configuration:write";

export interface AccessPolicy {
	allowRequest(
		req: import("fastify").FastifyRequest,
	): boolean | Promise<boolean>;
	authorizeWebSocket?(
		req: import("fastify").FastifyRequest,
	): boolean | Promise<boolean>;
	authorize(
		req: import("fastify").FastifyRequest,
		operation: Operation,
		target?: { profileId: string; sessionId?: string },
	): boolean | Promise<boolean>;
}

export async function createServer(options: {
	store: ConfigStore;
	publicDir: string;
	access: AccessPolicy;
	profiles?: Pick<
		ProfileService,
		| "listProfiles"
		| "getProfile"
		| "createProfile"
		| "updateProfile"
		| "deleteProfile"
		| "readProfileSettings"
		| "saveProfileSettings"
	>;
	packages?: Pick<PackageService, "listPackages" | "changePackage">;
	sessions?: SessionSocketService & Pick<SessionService, "close">;
}) {
	const app = Fastify({ bodyLimit: 1024 * 1024, logger: false });

	app.addHook("onRequest", async (req, reply) => {
		reply
			.header("Cache-Control", "no-store")
			.header("X-Content-Type-Options", "nosniff");

		if (!(await options.access.allowRequest(req)))
			return reply.code(403).send({ error: "Forbidden" });
	});

	if (options.sessions) {
		const sessions = options.sessions;
		await registerSessionSocket(app, sessions, options.access);
		app.addHook("onClose", async () => {
			await sessions.close();
		});
	}
	const authorized = options.access.authorize;

	if (options.profiles) {
		const profiles = options.profiles;
		app.get("/api/profiles", async (req, reply) => {
			if (!(await authorized(req, "configuration:read")))
				return reply.code(403).send({ error: "Forbidden" });
			return profiles.listProfiles();
		});
		app.get<{ Params: { id: string } }>(
			"/api/profiles/:id",
			async (req, reply) => {
				if (!(await authorized(req, "configuration:read")))
					return reply.code(403).send({ error: "Forbidden" });
				try {
					return await profiles.getProfile(req.params.id);
				} catch {
					return reply.code(404).send({ error: "Profile not found" });
				}
			},
		);
		app.get<{ Params: { id: string } }>(
			"/api/profiles/:id/settings",
			async (req, reply) => {
				if (!(await authorized(req, "configuration:read")))
					return reply.code(403).send({ error: "Forbidden" });
				try {
					const settings = await profiles.readProfileSettings(req.params.id);
					return reply
						.header("ETag", settingsRevision(settings))
						.send(settings);
				} catch {
					return reply
						.code(404)
						.send({ error: "Profile settings unavailable" });
				}
			},
		);
		app.put<{ Params: { id: string }; Body: unknown }>(
			"/api/profiles/:id/settings",
			async (req, reply) => {
				if (!(await authorized(req, "configuration:write")))
					return reply.code(403).send({ error: "Forbidden" });
				if (
					!req.body ||
					typeof req.body !== "object" ||
					Array.isArray(req.body)
				)
					return reply.code(400).send({ error: "Expected a JSON object" });
				try {
					const revision = await profiles.saveProfileSettings(
						req.params.id,
						req.body,
						req.headers["if-match"],
					);
					return reply.header("ETag", revision).send({ saved: true });
				} catch (error) {
					if (error instanceof SettingsConflict)
						return reply.code(412).send({ error: error.message });
					return reply
						.code(404)
						.send({ error: "Profile settings unavailable" });
				}
			},
		);
		app.get<{ Params: { id: string } }>(
			"/api/profiles/:id/packages",
			async (req, reply) => {
				const { id } = req.params;
				if (!(await authorized(req, "configuration:read", { profileId: id })))
					return reply.code(403).send({ error: "Forbidden" });
				try {
					await profiles.getProfile(id);
				} catch {
					return reply.code(404).send({ error: "Profile not found" });
				}
				if (!options.packages)
					return reply
						.code(503)
						.send({ error: "Package management unavailable" });
				try {
					return await options.packages.listPackages(id);
				} catch (error) {
					return reply.code(400).send({
						error:
							error instanceof PackageRequestError
								? error.message
								: "Unable to read configured packages. Check the profile JSON.",
					});
				}
			},
		);
		app.post<{
			Params: { id: string; action: string };
			Body: { source?: unknown; scope?: unknown };
		}>("/api/profiles/:id/packages/:action", async (req, reply) => {
			const { id, action } = req.params;
			if (!(await authorized(req, "configuration:write", { profileId: id })))
				return reply.code(403).send({ error: "Forbidden" });
			if (action !== "install" && action !== "update" && action !== "remove")
				return reply.code(404).send({ error: "Unknown package action" });
			const scope = req.body?.scope ?? "profile";
			if (scope !== "profile" && scope !== "workspace")
				return reply.code(400).send({ error: "Unknown package scope" });
			const source =
				typeof req.body?.source === "string" ? req.body.source.trim() : "";
			if (!source || source.length > 2048 || /[\r\n\0]/.test(source))
				return reply
					.code(400)
					.send({ error: "Enter a valid Pi package source." });
			try {
				await profiles.getProfile(id);
			} catch {
				return reply.code(404).send({ error: "Profile not found" });
			}
			if (!options.packages)
				return reply
					.code(503)
					.send({ error: "Package management unavailable" });
			try {
				const result = await options.packages.changePackage(
					id,
					action,
					source,
					req.headers["if-match"],
					scope,
				);
				return reply
					.header("ETag", settingsRevision(result.settings))
					.send(result);
			} catch (error) {
				if (error instanceof SettingsConflict)
					return reply.code(412).send({ error: error.message });
				if (error instanceof PackageRequestError)
					return reply.code(400).send({ error: error.message });
				if (error instanceof ProfileBusyError)
					return reply.code(409).send({
						error:
							"The profile is busy. Wait for its current operation or turn to finish.",
					});
				// Package command output is untrusted and may contain deployment credentials.
				return reply.code(502).send({
					error: `Package ${action} failed. Check the package source, credentials and server package tooling.`,
				});
			}
		});
		app.post<{ Body: { name?: unknown } }>(
			"/api/profiles",
			async (req, reply) => {
				if (!(await authorized(req, "configuration:write")))
					return reply.code(403).send({ error: "Forbidden" });
				if (typeof req.body?.name !== "string" || !req.body.name.trim())
					return reply.code(400).send({ error: "Profile name required" });
				return reply
					.code(201)
					.send(await profiles.createProfile(req.body.name));
			},
		);
		app.put<{ Params: { id: string }; Body: { name?: unknown } }>(
			"/api/profiles/:id",
			async (req, reply) => {
				if (!(await authorized(req, "configuration:write")))
					return reply.code(403).send({ error: "Forbidden" });
				if (typeof req.body?.name !== "string" || !req.body.name.trim())
					return reply.code(400).send({ error: "Profile name required" });
				try {
					return await profiles.updateProfile(req.params.id, req.body.name);
				} catch {
					return reply.code(404).send({ error: "Profile not found" });
				}
			},
		);
		app.delete<{ Params: { id: string } }>(
			"/api/profiles/:id",
			async (req, reply) => {
				if (!(await authorized(req, "configuration:write")))
					return reply.code(403).send({ error: "Forbidden" });
				if (req.params.id === "default")
					return reply
						.code(400)
						.send({ error: "Cannot delete default profile" });
				try {
					await profiles.deleteProfile(req.params.id);
					return reply.code(204).send();
				} catch (error) {
					if (error instanceof ProfileBusyError)
						return reply
							.code(409)
							.send({ error: "Profile has an active session" });
					return reply.code(404).send({ error: "Profile not found" });
				}
			},
		);
	}

	app.get("/api/editor", async (req, reply) =>
		(await authorized(req, "configuration:read"))
			? { enabled: true }
			: reply.code(403).send({ error: "Editor disabled" }),
	);

	app.get<{ Params: { name: string } }>(
		"/api/files/:name",
		async (req, reply) => {
			if (!(await authorized(req, "configuration:read")))
				return reply.code(403).send({ error: "Editor disabled" });

			try {
				if (req.params.name === "settings.json" && options.profiles) {
					const settings =
						await options.profiles.readProfileSettings("default");
					return reply
						.header("ETag", settingsRevision(settings))
						.send(settings);
				}
				return reply
					.type("application/json")
					.send(await options.store.read(req.params.name));
			} catch {
				return reply.code(404).send({ error: "Unknown file" });
			}
		},
	);

	app.put<{ Params: { name: string } }>(
		"/api/files/:name",
		async (req, reply) => {
			if (!(await authorized(req, "configuration:write")))
				return reply.code(403).send({ error: "Editor disabled" });

			try {
				const profiles = options.profiles;
				if (req.params.name === "settings.json" && profiles) {
					const revision = await profiles.saveProfileSettings(
						"default",
						req.body,
						req.headers["if-match"],
					);
					return reply.header("ETag", revision).send({ saved: true });
				}
				await options.store.save(req.params.name, req.body);
				return { saved: true };
			} catch (error) {
				if (error instanceof SettingsConflict)
					return reply.code(412).send({ error: error.message });
				return reply.code(400).send({ error: "Invalid file or JSON object" });
			}
		},
	);

	await app.register(staticFiles, {
		root: resolve(options.publicDir),
		prefix: "/",
	});

	return app;
}
