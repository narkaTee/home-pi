import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "vitest";
import { test as base } from "../../../test-support/fixtures.js";
import { createStandaloneServer } from "../src/server.js";

const frontendHtml = "<!doctype html><title>Standalone Pi test</title>";

const test = base.extend("app", async ({ tempDir: root }, { onCleanup }) => {
	const publicDir = join(root, "public");
	await mkdir(publicDir);
	await writeFile(join(publicDir, "index.html"), frontendHtml);

	const app = await createStandaloneServer({
		dataDir: join(root, "data"),
		publicDir,
	});
	onCleanup(() => app.close());
	return app;
});

test("serves the configured frontend", async ({ app }) => {
	const response = await app.inject("/");
	expect(response.statusCode).toBe(200);
	expect(response.body).toBe(frontendHtml);
});

test("identifies the standalone backend without accepting a bridge token", async ({
	app,
}) => {
	const probe = await app.inject("/api/connection");
	expect(probe.statusCode).toBe(204);
	expect(probe.headers["x-home-pi-session-protocol"]).toBe("1");
	const withToken = await app.inject({
		url: "/api/connection",
		headers: { authorization: "Bearer bridge-token" },
	});
	expect(withToken.statusCode).toBe(403);
	expect(withToken.headers["x-home-pi-session-protocol"]).toBe("1");
});

test("exposes the default profile on a fresh data directory", async ({
	app,
}) => {
	const response = await app.inject("/api/profiles");
	expect(response.statusCode).toBe(200);
	expect(response.json()).toEqual([expect.objectContaining({ id: "default" })]);
});
