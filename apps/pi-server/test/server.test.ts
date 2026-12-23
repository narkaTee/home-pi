import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type TestContext, test } from "vitest";
import { createStandaloneServer } from "../src/server.js";

const frontendHtml = "<!doctype html><title>Standalone Pi test</title>";

async function setup(t: TestContext) {
	const root = await mkdtemp(join(tmpdir(), "standalone-pi-"));
	t.onTestFinished(() => rm(root, { force: true, recursive: true }));
	const publicDir = join(root, "public");
	await mkdir(publicDir);
	await writeFile(join(publicDir, "index.html"), frontendHtml);

	const app = await createStandaloneServer({
		dataDir: join(root, "data"),
		publicDir,
	});
	t.onTestFinished(() => app.close());
	return app;
}

test("serves the configured frontend", async (t) => {
	const app = await setup(t);
	const response = await app.inject("/");
	expect(response.statusCode).toBe(200);
	expect(response.body).toBe(frontendHtml);
});

test("exposes the default profile on a fresh data directory", async (t) => {
	const app = await setup(t);
	const response = await app.inject("/api/profiles");
	expect(response.statusCode).toBe(200);
	expect(response.json()).toEqual([expect.objectContaining({ id: "default" })]);
});
