import { resolve } from "node:path";
import staticFiles from "@fastify/static";
import type { PromptRuntime } from "./pi-service.js";

export { DirectoryConfigStore } from "./config-store.js";
export { PiService } from "./pi-service.js";

import Fastify from "fastify";

export interface ConfigStore {
	read(name: string): Promise<string>;
	save(name: string, value: unknown): Promise<void>;
}

export type Operation =
	| "conversation"
	| "configuration:read"
	| "configuration:write";

export interface AccessPolicy {
	allowRequest(
		req: import("fastify").FastifyRequest,
	): boolean | Promise<boolean>;
	authorize(
		req: import("fastify").FastifyRequest,
		operation: Operation,
	): boolean | Promise<boolean>;
}

export async function createServer(options: {
	store: ConfigStore;
	runtime: PromptRuntime;
	publicDir: string;
	access: AccessPolicy;
}) {
	const app = Fastify({ bodyLimit: 1024 * 1024, logger: false });

	app.addHook("onRequest", async (req, reply) => {
		reply
			.header("Cache-Control", "no-store")
			.header("X-Content-Type-Options", "nosniff");

		if (!(await options.access.allowRequest(req)))
			return reply.code(403).send({ error: "Forbidden" });
	});

	const authorized = options.access.authorize;

	app.post<{ Body: { text?: unknown; sessionId?: unknown } }>(
		"/rpc/conversation",
		async (req, reply) => {
			if (!(await authorized(req, "conversation")))
				return reply.code(403).send({ error: "Forbidden" });
			if (
				!req.body ||
				typeof req.body.text !== "string" ||
				!req.body.text.trim() ||
				(req.body.sessionId !== undefined &&
					typeof req.body.sessionId !== "string")
			)
				return reply.code(400).send({ error: "Invalid request" });
			if (!options.runtime.conversation)
				return reply.code(503).send({ error: "Unavailable" });
			try {
				return await options.runtime.conversation(
					req.body.text,
					req.body.sessionId as string | undefined,
				);
			} catch (error) {
				const message =
					error instanceof Error ? error.message : "Runtime error";
				return reply
					.code(
						message === "SESSION_LOST"
							? 410
							: message === "SESSION_BUSY"
								? 409
								: 502,
					)
					.send({ error: message });
			}
		},
	);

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
				await options.store.save(req.params.name, req.body);
				return { saved: true };
			} catch {
				return reply.code(400).send({ error: "Invalid file or JSON object" });
			}
		},
	);

	app.post<{ Body: { prompt?: unknown } }>(
		"/api/prompt",
		async (req, reply) => {
			if (!(await authorized(req, "conversation")))
				return reply.code(403).send({ error: "Forbidden" });

			if (
				!req.body ||
				typeof req.body.prompt !== "string" ||
				!req.body.prompt.trim()
			)
				return reply.code(400).send({ error: "Prompt required" });

			try {
				return await options.runtime.prompt(req.body.prompt);
			} catch (error) {
				return reply.code(502).send({
					error: error instanceof Error ? error.message : String(error),
				});
			}
		},
	);

	await app.register(staticFiles, {
		root: resolve(options.publicDir),
		prefix: "/",
	});

	return app;
}
