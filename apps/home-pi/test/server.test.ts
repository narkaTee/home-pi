import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "@home-pi/pi-server";
import { describe } from "vitest";
import { test as base } from "../../../test-support/fixtures.js";
import { createAccess } from "../src/access.js";
import { registerFrontend } from "../src/frontend.js";

const frontendHtml = "<!doctype html><title>Home Pi test frontend</title>";

const local = {
	host: "localhost:8099",
	origin: "http://localhost:8099",
};

const test = base
	.extend("standalone", false)
	.extend("app", async ({ tempDir, standalone }, { onCleanup }) => {
		const store = new DirectoryConfigStore(join(tempDir, "data"));
		await store.init();
		const publicDir = join(tempDir, "public");
		await mkdir(publicDir);
		await writeFile(join(publicDir, "index.html"), frontendHtml);
		const app = await createServer({
			store,
			...createPiServices(store),
			access: createAccess(standalone, async (id) => id === "admin"),
		});
		onCleanup(() => app.close());
		await registerFrontend(app, publicDir);
		return app;
	});

describe("Home Assistant mode", () => {
	test("HA mode rejects frontend requests that do not come from Supervisor", async ({
		app,
	}) => {
		const response = await app.inject({ url: "/", remoteAddress: "127.0.0.1" });
		assert.equal(response.statusCode, 403);
	});

	test("HA mode denies editor access when ingress has no user identity", async ({
		app,
	}) => {
		const response = await app.inject({
			url: "/api/editor",
			remoteAddress: "172.30.32.2",
			headers: local,
		});
		assert.equal(response.statusCode, 403);
	});
});

describe("standalone mode", () => {
	const localTest = test.extend("standalone", true);

	localTest("local editor allows same-origin requests", async ({ app }) => {
		const response = await app.inject({ url: "/api/editor", headers: local });
		assert.equal(response.statusCode, 200);
	});

	localTest(
		"local editor denies requests from a different origin",
		async ({ app }) => {
			const response = await app.inject({
				url: "/api/editor",
				headers: { ...local, origin: "http://evil" },
			});
			assert.equal(response.statusCode, 403);
		},
	);

	localTest(
		"authorized local clients can save and read an allowed configuration file",
		async ({ app }) => {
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
		},
	);

	localTest("configuration writes reject JSON arrays", async ({ app }) => {
		const response = await app.inject({
			method: "PUT",
			url: "/api/files/auth.json",
			headers: local,
			payload: [],
		});
		assert.equal(response.statusCode, 400);
	});

	localTest(
		"configuration reads reject files outside the allowlist",
		async ({ app }) => {
			const response = await app.inject({
				url: "/api/files/other.json",
				headers: local,
			});
			assert.equal(response.statusCode, 404);
		},
	);

	localTest("local server serves the frontend root", async ({ app }) => {
		const response = await app.inject("/");
		assert.equal(response.statusCode, 200);
		assert.equal(response.body, frontendHtml);
	});
});
