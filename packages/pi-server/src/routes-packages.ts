import { PackageRequestError } from "@home-pi/pi-runtime";
import type { FastifyInstance } from "fastify";
import type { AccessPolicy } from "./access-policy.js";
import { InvalidProfileId, ProfileNotFound } from "./config-store/index.js";
import type { PackageService } from "./package-service.js";
import { ProfileBusyError } from "./profile-activity.js";

export type PackageRoutesService = Pick<
	PackageService,
	"listPackages" | "changePackage"
>;

export function registerPackageRoutes(
	app: FastifyInstance,
	{
		packages,
		access,
	}: { packages?: PackageRoutesService; access: AccessPolicy },
) {
	const authorized = access.authorize;
	app.get<{ Params: { id: string } }>(
		"/api/profiles/:id/packages",
		async (req, reply) => {
			const { id } = req.params;
			if (!(await authorized(req, "configuration:read", { profileId: id })))
				return reply.code(403).send({ error: "Forbidden" });
			if (!packages)
				return reply
					.code(503)
					.send({ error: "Package management unavailable" });
			try {
				return await packages.listPackages(id);
			} catch (error) {
				if (error instanceof ProfileNotFound)
					return reply.code(404).send({ error: error.message });
				if (
					error instanceof InvalidProfileId ||
					error instanceof PackageRequestError
				)
					return reply.code(400).send({ error: error.message });
				return reply.code(400).send({
					error: "Unable to read configured packages. Check the profile JSON.",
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
		const scope = req.body?.scope;
		if (scope !== undefined && scope !== "profile" && scope !== "workspace")
			return reply.code(400).send({ error: "Unknown package scope" });
		if (action !== "update" && scope === "profile")
			return reply.code(400).send({
				error: "Packages can only be installed or removed in the workspace.",
			});
		const source =
			typeof req.body?.source === "string" ? req.body.source.trim() : "";
		if (!source || source.length > 2048 || /[\r\n\0]/.test(source))
			return reply
				.code(400)
				.send({ error: "Enter a valid Pi package source." });
		if (!packages)
			return reply.code(503).send({ error: "Package management unavailable" });
		try {
			return await packages.changePackage(id, action, source);
		} catch (error) {
			if (error instanceof ProfileNotFound)
				return reply.code(404).send({ error: error.message });
			if (
				error instanceof InvalidProfileId ||
				error instanceof PackageRequestError
			)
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
}
