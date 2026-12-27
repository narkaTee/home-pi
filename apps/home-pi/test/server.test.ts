import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	CONNECTION_PATH,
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
			access: createAccess(standalone, [], "bridge-token"),
		});
		onCleanup(() => app.close());
		await registerFrontend(app, publicDir);
		return app;
	});

describe("Home Assistant mode", () => {
	test.for([
		{ status: 204 },
		{ status: 204, authorization: "Bearer bridge-token" },
		{ status: 403, authorization: "Bearer wrong-token" },
	])(
		"Core setup check returns $status",
		async ({ status, authorization }, { app }) => {
			const response = await app.inject({
				url: CONNECTION_PATH,
				remoteAddress: "172.30.32.1",
				headers: authorization ? { authorization } : {},
			});
			assert.equal(response.statusCode, status);
			assert.equal(response.headers["x-home-pi-session-protocol"], "1");
			assert.equal(
				response.headers["x-home-pi-assist-bridge"],
				authorization && status === 204 ? "verified" : undefined,
			);
			assert.equal(response.headers["cache-control"], "no-store");
			assert.equal(response.body, "");
		},
	);

	test("setup check does not let other peers or Core writes verify a token", async ({
		app,
	}) => {
		const authorization = "Bearer bridge-token";
		for (const request of [
			{ remoteAddress: "127.0.0.1", headers: { authorization } },
			{
				remoteAddress: "172.30.32.1",
				headers: { authorization, origin: "http://ha.local" },
			},
			{
				remoteAddress: "172.30.32.1",
				headers: { authorization, "x-remote-user-id": "admin" },
			},
			{
				remoteAddress: "172.30.32.1",
				headers: { authorization },
				method: "POST" as const,
			},
		]) {
			const response = await app.inject({ url: CONNECTION_PATH, ...request });
			assert.equal(response.statusCode, 403);
			assert.equal(response.headers["x-home-pi-session-protocol"], undefined);
		}
		const response = await app.inject({
			url: CONNECTION_PATH,
			remoteAddress: "172.30.32.2",
			headers: {
				authorization,
				"x-remote-user-id": "admin",
				"x-remote-user-groups": "system-admin",
			},
		});
		assert.equal(response.statusCode, 403);
	});

	test.for([
		{
			scenario: "administrator",
			id: "owner-id",
			groups: "system-admin",
			status: 200,
		},
		{
			scenario: "administrator with multiple groups",
			id: "admin",
			groups: "system-users, system-admin",
			address: "::ffff:172.30.32.2",
			status: 200,
		},
		{
			scenario: "regular user",
			id: "user",
			groups: "system-users",
			status: 403,
		},
		{ scenario: "missing groups", id: "admin", status: 403 },
		{ scenario: "missing identity", groups: "system-admin", status: 403 },
		{ scenario: "empty identity", id: "", groups: "system-admin", status: 403 },
		{
			scenario: "group with a similar name",
			id: "user",
			groups: "not-system-admin",
			status: 403,
		},
		{
			scenario: "headers from a non-Supervisor connection",
			id: "admin",
			groups: "system-admin",
			address: "127.0.0.1",
			status: 403,
		},
	])(
		"frontend and editor access for $scenario returns $status",
		async ({ id, groups, address = "172.30.32.2", status }, { app }) => {
			const headers: Record<string, string> = {};
			if (id !== undefined) headers["x-remote-user-id"] = id;
			if (groups !== undefined) headers["x-remote-user-groups"] = groups;
			const frontend = await app.inject({
				url: "/",
				remoteAddress: address,
				headers,
			});
			assert.equal(frontend.statusCode, status);
			if (status === 200) assert.equal(frontend.body, frontendHtml);

			const editor = await app.inject({
				url: "/api/editor",
				remoteAddress: address,
				headers,
			});
			assert.equal(editor.statusCode, status);
		},
	);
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
