import { randomUUID } from "node:crypto";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { AccessPolicy } from "./access-policy.js";

const validName = (name: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);

export class ServerEnvironment {
	private readonly path: string;
	private readonly fallbacks = new Map<string, string | undefined>();
	private writes: Promise<void> = Promise.resolve();
	private setOverride(name: string, value: string) {
		if (!this.fallbacks.has(name)) this.fallbacks.set(name, process.env[name]);
		process.env[name] = value;
	}
	private removeOverride(name: string) {
		if (!this.fallbacks.has(name)) return;
		const fallback = this.fallbacks.get(name);
		if (fallback === undefined) delete process.env[name];
		else process.env[name] = fallback;
		this.fallbacks.delete(name);
	}
	constructor(dir: string) {
		this.path = join(dir, "environment.json");
	}
	private async read(): Promise<Record<string, string>> {
		let raw: string;
		try {
			raw = await readFile(this.path, "utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
			throw error;
		}
		const data: unknown = JSON.parse(raw);
		if (
			!data ||
			typeof data !== "object" ||
			Array.isArray(data) ||
			Object.entries(data).some(
				([name, value]) =>
					!validName(name) || typeof value !== "string" || value.includes("\0"),
			)
		)
			throw new Error("Invalid server environment");
		return data as Record<string, string>;
	}
	async apply() {
		for (const [name, value] of Object.entries(await this.read()))
			this.setOverride(name, value);
	}
	async names() {
		await this.writes;
		return Object.keys(await this.read()).sort();
	}
	async change(name: string, value: string | null) {
		if (
			!validName(name) ||
			(value !== null && (typeof value !== "string" || value.includes("\0")))
		)
			throw new Error("Invalid environment variable");
		const task = this.writes.then(async () => {
			const data = await this.read();
			if (value === null) delete data[name];
			else
				Object.defineProperty(data, name, {
					value,
					enumerable: true,
					configurable: true,
					writable: true,
				});
			const temp = `${this.path}.${randomUUID()}.tmp`;
			try {
				await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, {
					mode: 0o600,
					flag: "wx",
				});
				await rename(temp, this.path);
			} finally {
				await unlink(temp).catch(() => {});
			}
			if (value === null) this.removeOverride(name);
			else this.setOverride(name, value);
		});
		this.writes = task.catch(() => {});
		await task;
	}
}

export function registerEnvironmentRoutes(
	app: FastifyInstance,
	environment: ServerEnvironment,
	access: AccessPolicy,
) {
	app.get("/api/environment", async (req, reply) => {
		if (!(await access.authorize(req, "configuration:read")))
			return reply.code(403).send({ error: "Forbidden" });
		return { names: await environment.names() };
	});
	app.put<{ Params: { name: string }; Body: { value?: unknown } }>(
		"/api/environment/:name",
		async (req, reply) => {
			if (!(await access.authorize(req, "configuration:write")))
				return reply.code(403).send({ error: "Forbidden" });
			if (
				!validName(req.params.name) ||
				typeof req.body?.value !== "string" ||
				req.body.value.includes("\0")
			)
				return reply.code(400).send({ error: "Invalid environment variable" });
			await environment.change(req.params.name, req.body.value);
			return { saved: true };
		},
	);
	app.delete<{ Params: { name: string } }>(
		"/api/environment/:name",
		async (req, reply) => {
			if (!(await access.authorize(req, "configuration:write")))
				return reply.code(403).send({ error: "Forbidden" });
			if (!validName(req.params.name))
				return reply.code(400).send({ error: "Invalid environment variable" });
			await environment.change(req.params.name, null);
			return { deleted: true };
		},
	);
}
