import { resolve } from "node:path";
import staticFiles from "@fastify/static";
import Fastify from "fastify";
import type { AdminVerifier } from "./admin.js";
import type { ConfigStore } from "./config-store.js";
import type { PromptRuntime } from "./pi-runtime.js";

export async function createServer(options: {
	standalone: boolean;
	store: ConfigStore;
	runtime: PromptRuntime;
	publicDir: string;
	isAdmin: AdminVerifier;
}) {
	const app = Fastify({ bodyLimit: 1024 * 1024, logger: false });

	app.addHook("onRequest", async (req, reply) => {
		reply
			.header("Cache-Control", "no-store")
			.header("X-Content-Type-Options", "nosniff");

		const address = req.raw.socket.remoteAddress;

		if (
			!options.standalone &&
			address !== "172.30.32.2" &&
			address !== "::ffff:172.30.32.2"
		)
			return reply.code(403).send({ error: "Forbidden" });
	});

	function local(req: import("fastify").FastifyRequest) {
		const host = req.headers.host;

		return (
			options.standalone &&
			["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
				req.raw.socket.remoteAddress ?? "",
			) &&
			!!host &&
			/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) &&
			req.headers["x-home-pi"] === "1" &&
			(!req.headers.origin || req.headers.origin === `http://${host}`)
		);
	}

	async function authorized(req: import("fastify").FastifyRequest) {
		if (options.standalone) return local(req);

		const id = req.headers["x-remote-user-id"];
		if (req.headers["x-home-pi"] !== "1" || typeof id !== "string" || !id)
			return false;

		try {
			return await options.isAdmin(id);
		} catch {
			return false;
		}
	}

	app.get("/api/editor", async (req, reply) =>
		(await authorized(req))
			? { enabled: true }
			: reply.code(403).send({ error: "Editor disabled" }),
	);

	app.get<{ Params: { name: string } }>(
		"/api/files/:name",
		async (req, reply) => {
			if (!(await authorized(req)))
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
			if (!(await authorized(req)))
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
			if (!(await authorized(req)))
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
