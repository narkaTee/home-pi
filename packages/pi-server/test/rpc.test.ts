import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { createAccess } from "../../../home-pi-app/src/access.js";
import { DirectoryConfigStore } from "../src/config-store.js";
import { createServer } from "../src/index.js";

test("internal RPC is unauthenticated but cannot access configuration", async () => {
	const dir = await mkdtemp(join(tmpdir(), "home-pi-rpc-"));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	const app = await createServer({
		store,
		publicDir: resolve("packages/pi-web/public"),
		access: createAccess(false, async () => false),
		runtime: {
			prompt: async () => ({}),
			conversation: async (_text, id) => {
				if (id) throw new Error("SESSION_LOST");
				return { sessionId: "id", text: "ok" };
			},
		},
	});
	try {
		const request = {
			method: "POST" as const,
			url: "/rpc/conversation",
			remoteAddress: "172.30.32.4",
			payload: { text: "hi" },
		};
		assert.equal((await app.inject(request)).json().text, "ok");
		assert.equal(
			(
				await app.inject({
					...request,
					payload: { text: "hi", sessionId: "lost" },
				})
			).statusCode,
			410,
		);
		assert.equal(
			(
				await app.inject({
					method: "GET",
					url: "/api/files/auth.json",
					remoteAddress: "172.30.32.4",
				})
			).statusCode,
			403,
		);
		assert.equal(
			(
				await app.inject({
					method: "GET",
					url: "/rpc/../api/files/auth.json",
					remoteAddress: "172.30.32.4",
				})
			).statusCode,
			403,
		);
	} finally {
		await app.close();
		await rm(dir, { recursive: true, force: true });
	}
});
