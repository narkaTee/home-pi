import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "@home-pi/pi-server";
import { createAccess } from "../src/access.js";
import { registerFrontend } from "../src/frontend.js";

const frontendHtml = "<!doctype html><title>Home Pi test frontend</title>";

async function setup(standalone: boolean) {
	const dir = await mkdtemp(join(tmpdir(), "home-pi-"));
	const store = new DirectoryConfigStore(join(dir, "data"));
	await store.init();
	const publicDir = join(dir, "public");
	await mkdir(publicDir);
	await writeFile(join(publicDir, "index.html"), frontendHtml);
	const app = await createServer({
		store,
		...createPiServices(store),
		access: createAccess(standalone, async (id) => id === "admin"),
	});
	await registerFrontend(app, publicDir);
	return {
		app,
		store,
		close: async () => {
			await app.close();
			await rm(dir, { recursive: true, force: true });
		},
	};
}
const local = {
	host: "localhost:8099",
	origin: "http://localhost:8099",
};
async function withHaServer(
	run: (app: Awaited<ReturnType<typeof createServer>>) => Promise<void>,
) {
	const { app, close } = await setup(false);
	try {
		await run(app);
	} finally {
		await close();
	}
}

test("HA mode rejects frontend requests that do not come from Supervisor", async () =>
	withHaServer(async (app) => {
		const response = await app.inject({ url: "/", remoteAddress: "127.0.0.1" });
		assert.equal(response.statusCode, 403);
	}));

test("HA mode denies editor access when ingress has no user identity", async () =>
	withHaServer(async (app) => {
		const response = await app.inject({
			url: "/api/editor",
			remoteAddress: "172.30.32.2",
			headers: local,
		});
		assert.equal(response.statusCode, 403);
	}));

async function withLocalServer(
	run: (app: Awaited<ReturnType<typeof createServer>>) => Promise<void>,
) {
	const { app, close } = await setup(true);
	try {
		await run(app);
	} finally {
		await close();
	}
}

test("local editor allows same-origin requests", async () =>
	withLocalServer(async (app) => {
		const response = await app.inject({ url: "/api/editor", headers: local });
		assert.equal(response.statusCode, 200);
	}));

test("local editor denies requests from a different origin", async () =>
	withLocalServer(async (app) => {
		const response = await app.inject({
			url: "/api/editor",
			headers: { ...local, origin: "http://evil" },
		});
		assert.equal(response.statusCode, 403);
	}));

test("authorized local clients can save and read an allowed configuration file", async () =>
	withLocalServer(async (app) => {
		const snapshot = await app.inject({
			url: "/api/files/settings.json",
			headers: local,
		});
		const saved = await app.inject({
			method: "PUT",
			url: "/api/files/settings.json",
			headers: { ...local, "if-match": snapshot.headers.etag },
			payload: { defaultModel: "example" },
		});
		assert.equal(saved.statusCode, 200);
		const read = await app.inject({
			url: "/api/files/settings.json",
			headers: local,
		});
		assert.equal(read.json().defaultModel, "example");
	}));

test("configuration writes reject JSON arrays", async () =>
	withLocalServer(async (app) => {
		const response = await app.inject({
			method: "PUT",
			url: "/api/files/auth.json",
			headers: local,
			payload: [],
		});
		assert.equal(response.statusCode, 400);
	}));

test("configuration reads reject files outside the allowlist", async () =>
	withLocalServer(async (app) => {
		const response = await app.inject({
			url: "/api/files/other.json",
			headers: local,
		});
		assert.equal(response.statusCode, 404);
	}));

test("local server serves the frontend root", async () =>
	withLocalServer(async (app) => {
		const response = await app.inject("/");
		assert.equal(response.statusCode, 200);
		assert.equal(response.body, frontendHtml);
	}));
