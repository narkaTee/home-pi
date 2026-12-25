import type { FastifyInstance } from "fastify";
import type { AccessPolicy } from "./access-policy.js";
import {
	InvalidProfileId,
	ProfileNotFound,
	SettingsConflict,
} from "./config-store/index.js";
import { ProfileBusyError } from "./profile-activity.js";
import {
	InvalidImageGenerationProfile,
	type ProfileService,
} from "./profile-service.js";

export type ProfileRoutesService = Pick<
	ProfileService,
	| "listProfiles"
	| "getProfile"
	| "getCapabilities"
	| "createProfile"
	| "updateProfile"
	| "deleteProfile"
	| "readProfileSettings"
	| "saveProfileSettings"
>;

export function registerProfileRoutes(
	app: FastifyInstance,
	{
		profiles,
		access,
	}: {
		profiles: ProfileRoutesService;
		access: AccessPolicy;
	},
) {
	const authorized = access.authorize;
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
			} catch (error) {
				if (error instanceof InvalidProfileId)
					return reply.code(400).send({ error: error.message });
				return reply.code(404).send({ error: "Profile not found" });
			}
		},
	);
	app.get<{ Params: { id: string } }>(
		"/api/profiles/:id/capabilities",
		async (req, reply) => {
			if (!(await authorized(req, "configuration:read")))
				return reply.code(403).send({ error: "Forbidden" });
			try {
				return await profiles.getCapabilities(req.params.id);
			} catch (error) {
				if (error instanceof InvalidProfileId)
					return reply.code(400).send({ error: error.message });
				if (error instanceof ProfileNotFound)
					return reply.code(404).send({ error: "Profile not found" });
				return reply
					.code(503)
					.send({ error: "Could not determine profile capabilities" });
			}
		},
	);
	app.get<{ Params: { id: string } }>(
		"/api/profiles/:id/settings",
		async (req, reply) => {
			if (!(await authorized(req, "configuration:read")))
				return reply.code(403).send({ error: "Forbidden" });
			try {
				const { settings, revision } = await profiles.readProfileSettings(
					req.params.id,
				);
				return reply.header("ETag", revision).send(settings);
			} catch (error) {
				if (error instanceof InvalidProfileId)
					return reply.code(400).send({ error: error.message });
				return reply.code(404).send({ error: "Profile settings unavailable" });
			}
		},
	);
	app.put<{ Params: { id: string }; Body: unknown }>(
		"/api/profiles/:id/settings",
		async (req, reply) => {
			if (!(await authorized(req, "configuration:write")))
				return reply.code(403).send({ error: "Forbidden" });
			if (!req.body || typeof req.body !== "object" || Array.isArray(req.body))
				return reply.code(400).send({ error: "Expected a JSON object" });
			try {
				const revision = await profiles.saveProfileSettings(
					req.params.id,
					req.body,
					req.headers["if-match"],
				);
				return reply.header("ETag", revision).send({ saved: true });
			} catch (error) {
				if (error instanceof InvalidProfileId)
					return reply.code(400).send({ error: error.message });
				if (error instanceof SettingsConflict)
					return reply.code(412).send({ error: error.message });
				return reply.code(404).send({ error: "Profile settings unavailable" });
			}
		},
	);
	app.post<{ Body: { name?: unknown } }>(
		"/api/profiles",
		async (req, reply) => {
			if (!(await authorized(req, "configuration:write")))
				return reply.code(403).send({ error: "Forbidden" });
			if (typeof req.body?.name !== "string" || !req.body.name.trim())
				return reply.code(400).send({ error: "Profile name required" });
			return reply.code(201).send(await profiles.createProfile(req.body.name));
		},
	);
	app.put<{
		Params: { id: string };
		Body: { name?: unknown; imageGenerationProfileId?: unknown };
	}>("/api/profiles/:id", async (req, reply) => {
		if (!(await authorized(req, "configuration:write")))
			return reply.code(403).send({ error: "Forbidden" });
		if (typeof req.body?.name !== "string" || !req.body.name.trim())
			return reply.code(400).send({ error: "Profile name required" });
		const { imageGenerationProfileId } = req.body;
		if (
			imageGenerationProfileId != null &&
			typeof imageGenerationProfileId !== "string"
		)
			return reply
				.code(400)
				.send({ error: "Invalid image generation profile ID" });
		try {
			return await profiles.updateProfile(
				req.params.id,
				req.body.name,
				imageGenerationProfileId,
			);
		} catch (error) {
			if (
				error instanceof InvalidProfileId ||
				error instanceof InvalidImageGenerationProfile
			)
				return reply.code(400).send({ error: error.message });
			return reply.code(404).send({ error: "Profile not found" });
		}
	});
	app.delete<{ Params: { id: string } }>(
		"/api/profiles/:id",
		async (req, reply) => {
			if (!(await authorized(req, "configuration:write")))
				return reply.code(403).send({ error: "Forbidden" });
			if (req.params.id === "default")
				return reply.code(400).send({ error: "Cannot delete default profile" });
			try {
				await profiles.deleteProfile(req.params.id);
				return reply.code(204).send();
			} catch (error) {
				if (error instanceof InvalidProfileId)
					return reply.code(400).send({ error: error.message });
				if (error instanceof ProfileBusyError)
					return reply
						.code(409)
						.send({ error: "Profile has an active session" });
				return reply.code(404).send({ error: "Profile not found" });
			}
		},
	);
}
