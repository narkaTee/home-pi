import assert from "node:assert/strict";
import { test } from "node:test";
import { publicDir } from "@home-pi/pi-web";
import { createServer } from "../src/index.js";

test("legacy prompt and conversation endpoints are unavailable", async () => {
	const app = await createServer({
		store: { read: async () => "{}", save: async () => {} },
		runtime: { prompt: async () => ({}) },
		publicDir,
		access: { allowRequest: () => true, authorize: () => true },
	});
	try {
		for (const url of ["/api/prompt", "/rpc/conversation"]) {
			const response = await app.inject({
				method: "POST",
				url,
				payload: { text: "hello", prompt: "hello" },
			});
			assert.equal(response.statusCode, 404);
		}
	} finally {
		await app.close();
	}
});
