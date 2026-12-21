import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "../src/index.js";

test("legacy prompt and conversation endpoints are unavailable", async () => {
	const app = await createServer({
		store: { read: async () => "{}", save: async () => {} },
		access: { allowRequest: () => true, authorize: () => true },
	});
	try {
		assert.equal((await app.inject("/")).statusCode, 404);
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
