import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	CONNECTION_PATH,
	createPiServices,
	createServer,
	DirectoryConfigStore,
	TOOL_BRIDGE_PATH,
} from "@home-pi/pi-server";
import { describe } from "vitest";
import { test as base } from "../../../test-support/fixtures.js";
import { createAccess } from "../src/access.js";
import { registerFrontend } from "../src/frontend.js";

const frontendHtml = "<!doctype html><title>Home Pi test frontend</title>";

const ingressAdmin = {
	"x-remote-user-id": "admin",
	"x-remote-user-groups": "system-admin",
};
const adminRequest = {
	remoteAddress: "172.30.32.2",
	headers: ingressAdmin,
};

const test = base
	.extend("app", async ({ tempDir }, { onCleanup }) => {
		const store = new DirectoryConfigStore(join(tempDir, "data"));
		await store.init();
		const publicDir = join(tempDir, "public");
		await mkdir(publicDir);
		await writeFile(join(publicDir, "index.html"), frontendHtml);
		const access = createAccess();
		const app = await createServer({
			store,
			...createPiServices(store),
			access,
		});
		onCleanup(() => app.close());
		await registerFrontend(app, publicDir);
		return app;
	})
	.extend("bridgeToken", async ({ app }) => {
		const copy = await app.inject({
			...adminRequest,
			url: TOOL_BRIDGE_PATH,
			method: "POST",
		});
		assert.equal(copy.statusCode, 200);
		return copy.json<{ token: string }>().token;
	});

describe("Home Assistant access", () => {
	test("Ingress admins can request the token without caching it", async ({
		app,
	}) => {
		const request = {
			url: TOOL_BRIDGE_PATH,
			remoteAddress: "172.30.32.2",
			headers: ingressAdmin,
		};
		const availability = await app.inject(request);
		assert.equal(availability.statusCode, 200);
		assert.deepEqual(availability.json(), { available: true });

		const copy = await app.inject({ ...request, method: "POST" });
		assert.equal(copy.statusCode, 200);
		assert.match(copy.json<{ token: string }>().token, /^[A-Za-z0-9_-]{43}$/);
		assert.equal(copy.headers["cache-control"], "no-store");
	});

	test("rotates the token for new connections without restarting", async ({
		app,
		bridgeToken,
	}) => {
		const rotate = await app.inject({
			...adminRequest,
			url: TOOL_BRIDGE_PATH,
			method: "PUT",
		});
		assert.equal(rotate.statusCode, 200);
		assert.deepEqual(rotate.json(), { rotated: true });
		const copy = await app.inject({
			...adminRequest,
			url: TOOL_BRIDGE_PATH,
			method: "POST",
		});
		const { token } = copy.json();
		assert.notEqual(token, bridgeToken);

		for (const [candidate, expected] of [
			[bridgeToken, 403],
			[token, 204],
		]) {
			const verify = await app.inject({
				url: CONNECTION_PATH,
				remoteAddress: "172.30.32.1",
				headers: { authorization: `Bearer ${candidate}` },
			});
			assert.equal(verify.statusCode, expected);
		}
	});

	test("Core and other peers cannot retrieve or rotate the token", async ({
		app,
		bridgeToken,
	}) => {
		for (const request of [
			{
				remoteAddress: "172.30.32.1",
				headers: { authorization: `Bearer ${bridgeToken}` },
			},
			{ remoteAddress: "172.30.32.1", headers: ingressAdmin },
			{ remoteAddress: "172.30.32.3", headers: ingressAdmin },
			{
				remoteAddress: "172.30.32.2",
				headers: {
					"x-remote-user-id": "user",
					"x-remote-user-groups": "system-users",
				},
			},
		]) {
			for (const method of ["GET", "POST", "PUT"] as const) {
				const response = await app.inject({
					method,
					url: TOOL_BRIDGE_PATH,
					...request,
				});
				assert.equal(response.statusCode, 403);
				assert.deepEqual(response.json(), { error: "Forbidden" });
			}
		}
	});

	test.for([
		{ status: 204, tokenCase: "none" },
		{ status: 204, tokenCase: "valid" },
		{ status: 403, tokenCase: "invalid" },
	])(
		"Core setup check returns $status",
		async ({ status, tokenCase }, { app, bridgeToken }) => {
			const authorization =
				tokenCase === "none"
					? undefined
					: tokenCase === "valid"
						? `Bearer ${bridgeToken}`
						: "Bearer wrong-token";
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
		bridgeToken,
	}) => {
		const authorization = `Bearer ${bridgeToken}`;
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

describe("Configuration via admin Ingress", () => {
	test("administrators can save and read an allowed configuration file", async ({
		app,
	}) => {
		const snapshot = await app.inject({
			url: "/api/files/settings.json",
			...adminRequest,
		});
		const saved = await app.inject({
			method: "PUT",
			url: "/api/files/settings.json",
			...adminRequest,
			headers: { ...adminRequest.headers, "if-match": snapshot.headers.etag },
			payload: { defaultModel: "example" },
		});
		assert.equal(saved.statusCode, 200);
		const read = await app.inject({
			url: "/api/files/settings.json",
			...adminRequest,
		});
		assert.equal(read.json().defaultModel, "example");
	});

	test("configuration writes reject JSON arrays", async ({ app }) => {
		const response = await app.inject({
			method: "PUT",
			url: "/api/files/auth.json",
			...adminRequest,
			payload: [],
		});
		assert.equal(response.statusCode, 400);
	});

	test("configuration reads reject files outside the allowlist", async ({
		app,
	}) => {
		const response = await app.inject({
			url: "/api/files/other.json",
			...adminRequest,
		});
		assert.equal(response.statusCode, 404);
	});
});
