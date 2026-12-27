import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
	createServer,
	DirectoryConfigStore,
	ServerEnvironment,
} from "../src/index.js";

test("environment settings are private, persistent, validated and applied immediately", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-env-"));
	const old = process.env.PI_TEST_ENV_SECRET;
	try {
		const store = new DirectoryConfigStore(dir);
		await store.init();
		const environment = new ServerEnvironment(dir);
		await using app = await createServer({
			store,
			environment,
			access: { allowRequest: () => true, authorize: () => true },
		});
		expect(
			(
				await app.inject({
					method: "PUT",
					url: "/api/environment/PI_TEST_ENV_SECRET",
					payload: { value: "secret" },
				})
			).statusCode,
		).toBe(200);
		expect(process.env.PI_TEST_ENV_SECRET).toBe("secret");
		const list = await app.inject({ method: "GET", url: "/api/environment" });
		expect(list.json()).toEqual({ names: ["PI_TEST_ENV_SECRET"] });
		expect(list.body).not.toContain("secret");
		expect((await stat(join(dir, "environment.json"))).mode & 0o777).toBe(
			0o600,
		);
		expect(
			(
				await app.inject({
					method: "PUT",
					url: "/api/environment/1invalid",
					payload: { value: "x" },
				})
			).statusCode,
		).toBe(400);
		await app.inject({
			method: "DELETE",
			url: "/api/environment/PI_TEST_ENV_SECRET",
		});
		expect(process.env.PI_TEST_ENV_SECRET).toBe(old);
		expect(
			JSON.parse(await readFile(join(dir, "environment.json"), "utf8")),
		).toEqual({});
	} finally {
		if (old === undefined) delete process.env.PI_TEST_ENV_SECRET;
		else process.env.PI_TEST_ENV_SECRET = old;
		await rm(dir, { recursive: true, force: true });
	}
});

test("environment API requires configuration permissions", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-env-"));
	try {
		const store = new DirectoryConfigStore(dir);
		await store.init();
		await using app = await createServer({
			store,
			environment: new ServerEnvironment(dir),
			access: { allowRequest: () => true, authorize: () => false },
		});
		for (const request of [
			{ method: "GET", url: "/api/environment" },
			{
				method: "PUT",
				url: "/api/environment/KEY",
				payload: { value: "secret" },
			},
			{ method: "DELETE", url: "/api/environment/KEY" },
		] as const)
			expect((await app.inject(request)).statusCode).toBe(403);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("fallbacks are captured per process and restored after replacement or deletion", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-env-"));
	const key = "PI_TEST_ENV_FALLBACK";
	const old = process.env[key];
	try {
		process.env[key] = "first inherited";
		const first = new ServerEnvironment(dir);
		await first.apply();
		await first.change(key, "first override");
		await first.change(key, "second override");
		await first.change(key, null);
		expect(process.env[key]).toBe("first inherited");
		await first.change(key, "persisted");
		// Simulate a new process with a different inherited environment.
		process.env[key] = "new inherited";
		const second = new ServerEnvironment(dir);
		await second.apply();
		await second.apply();
		expect(process.env[key]).toBe("persisted");
		await second.change(key, null);
		expect(process.env[key]).toBe("new inherited");
		delete process.env[key];
		await second.change(key, "temporary");
		await second.change(key, null);
		expect(process.env[key]).toBeUndefined();
		process.env[key] = "";
		await second.change(key, "temporary");
		await second.change(key, null);
		expect(process.env[key]).toBe("");
	} finally {
		if (old === undefined) delete process.env[key];
		else process.env[key] = old;
		await rm(dir, { recursive: true, force: true });
	}
});

test.each(["constructor", "toString", "__proto__"])(
	"deletion does not restore an inherited object property for %s",
	async (key) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-env-"));
		const old = Object.hasOwn(process.env, key) ? process.env[key] : undefined;
		try {
			delete process.env[key];
			const environment = new ServerEnvironment(dir);
			await environment.change(key, "temporary");
			expect(process.env[key]).toBe("temporary");
			await environment.change(key, null);
			expect(Object.hasOwn(process.env, key)).toBe(false);
		} finally {
			if (old === undefined) delete process.env[key];
			else process.env[key] = old;
			await rm(dir, { recursive: true, force: true });
		}
	},
);

test("failed writes do not change the process environment", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-env-"));
	const key = "PI_TEST_ENV_FAILED";
	const old = process.env[key];
	try {
		process.env[key] = "inherited";
		const environment = new ServerEnvironment(join(dir, "missing"));
		await expect(environment.change(key, "override")).rejects.toThrow();
		expect(process.env[key]).toBe("inherited");
	} finally {
		if (old === undefined) delete process.env[key];
		else process.env[key] = old;
		await rm(dir, { recursive: true, force: true });
	}
});
