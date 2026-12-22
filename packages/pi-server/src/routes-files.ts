import type { FastifyInstance } from "fastify";
import type { AccessPolicy } from "./access-policy.js";
import { type ConfigStore, SettingsConflict } from "./config-store/index.js";

export function registerFileRoutes(
	app: FastifyInstance,
	{ store, access }: { store: ConfigStore; access: AccessPolicy },
) {
	const authorized = access.authorize;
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
				if (req.params.name === "settings.json") {
					const { settings, revision } = await store.readProfileSettings(
						store.defaultProfileId ?? "default",
					);
					return reply.header("ETag", revision).send(settings);
				}
				return reply
					.type("application/json")
					.send(await store.read(req.params.name));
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
				if (req.params.name === "settings.json") {
					const revision = await store.saveProfileSettings(
						store.defaultProfileId ?? "default",
						req.body,
						req.headers["if-match"],
					);
					return reply.header("ETag", revision).send({ saved: true });
				}
				await store.save(req.params.name, req.body);
				return { saved: true };
			} catch (error) {
				if (error instanceof SettingsConflict)
					return reply.code(412).send({ error: error.message });
				return reply.code(400).send({ error: "Invalid file or JSON object" });
			}
		},
	);
}
