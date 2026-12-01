import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { type ConfigStore, createServer } from "../src/index.js";

test("server accepts a non-filesystem config store", async () => {
	const files = new Map<string, string>();
	const store: ConfigStore = {
		async read(name) {
			return files.get(name) ?? "{}";
		},
		async save(name, value) {
			files.set(name, JSON.stringify(value));
		},
	};
	const app = await createServer({
		store,
		runtime: { prompt: async () => ({}) },
		publicDir: resolve("packages/pi-web/dist/client"),
		access: { allowRequest: () => true, authorize: () => true },
	});
	try {
		const saved = await app.inject({
			method: "PUT",
			url: "/api/files/profile.json",
			payload: { name: "test" },
		});
		assert.equal(saved.statusCode, 200);
		const read = await app.inject({
			method: "GET",
			url: "/api/files/profile.json",
		});
		assert.deepEqual(read.json(), { name: "test" });
	} finally {
		await app.close();
	}
});
