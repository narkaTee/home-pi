import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { createAccess } from "../../../home-pi-app/src/access.js";
import { DirectoryConfigStore } from "../src/config-store.js";
import { createServer } from "../src/index.js";

async function setup(standalone: boolean) {
	const dir = await mkdtemp(join(tmpdir(), "home-pi-"));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	const app = await createServer({
		store,
		runtime: { prompt: async (text) => ({ text: `reply: ${text}` }) },
		access: createAccess(standalone, async (id) => id === "admin"),
		publicDir: resolve("packages/pi-web/public"),
	});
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
	"x-home-pi": "1",
};
test("HA rejects direct clients and editor denies ingress", async () => {
	const { app, close } = await setup(false);
	try {
		assert.equal(
			(await app.inject({ url: "/", remoteAddress: "127.0.0.1" })).statusCode,
			403,
		);
		assert.equal(
			(
				await app.inject({
					url: "/api/editor",
					remoteAddress: "172.30.32.2",
					headers: local,
				})
			).statusCode,
			403,
		);
		assert.equal(
			(
				await app.inject({
					method: "POST",
					url: "/api/prompt",
					remoteAddress: "172.30.32.2",
					payload: { prompt: "hi" },
					headers: { ...local, "x-remote-user-id": "admin" },
				})
			).json().text,
			"reply: hi",
		);
	} finally {
		await close();
	}
});
test("local editor validates files and prompt uses runtime", async () => {
	const { app, close } = await setup(true);
	try {
		assert.equal((await app.inject({ url: "/api/editor" })).statusCode, 403);
		assert.equal(
			(
				await app.inject({
					url: "/api/editor",
					headers: { ...local, origin: "http://evil" },
				})
			).statusCode,
			403,
		);
		assert.equal(
			(
				await app.inject({
					method: "PUT",
					url: "/api/files/settings.json",
					headers: local,
					payload: { defaultModel: "example" },
				})
			).statusCode,
			200,
		);
		assert.equal(
			(
				await app.inject({ url: "/api/files/settings.json", headers: local })
			).json().defaultModel,
			"example",
		);
		assert.equal(
			(
				await app.inject({
					method: "PUT",
					url: "/api/files/auth.json",
					headers: local,
					payload: [],
				})
			).statusCode,
			400,
		);
		assert.equal(
			(await app.inject({ url: "/api/files/other.json", headers: local }))
				.statusCode,
			404,
		);
		assert.equal(
			(
				await app.inject({
					method: "POST",
					url: "/api/prompt",
					headers: local,
					payload: { prompt: "hi" },
				})
			).json().text,
			"reply: hi",
		);
		assert.equal(
			(
				await app.inject({
					method: "POST",
					url: "/api/prompt",
					headers: local,
					payload: { prompt: "" },
				})
			).statusCode,
			400,
		);
		assert.equal((await app.inject({ url: "/" })).statusCode, 200);
	} finally {
		await close();
	}
});
