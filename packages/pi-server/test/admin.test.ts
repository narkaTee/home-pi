import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { createAccess } from "../../../home-pi-app/src/access.js";
import { DirectoryConfigStore } from "../src/config-store.js";
import { createServer } from "../src/index.js";

test("ingress editor requires verified administrator and fails closed", async () => {
	const dir = await mkdtemp(join(tmpdir(), "home-pi-admin-"));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	const app = await createServer({
		store,
		runtime: { prompt: async () => ({}) },
		publicDir: resolve("packages/pi-web/public"),
		access: createAccess(false, async (id) => {
			if (id === "error") throw Error("offline");
			return id === "admin";
		}),
	});
	try {
		for (const [id, status] of [
			["admin", 200],
			["user", 403],
			["error", 403],
			["", 403],
		] as const) {
			const response = await app.inject({
				url: "/api/editor",
				remoteAddress: "172.30.32.2",
				headers: { "x-home-pi": "1", "x-remote-user-id": id },
			});
			assert.equal(response.statusCode, status);
		}
	} finally {
		await app.close();
		await rm(dir, { recursive: true, force: true });
	}
});
