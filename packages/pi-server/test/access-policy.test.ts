import assert from "node:assert/strict";
import { test } from "node:test";
import { publicDir } from "@home-pi/pi-web";
import { createServer, type Operation } from "../src/index.js";

test("each API route enforces its declared operation", async () => {
	const operations: Operation[] = [];
	const app = await createServer({
		store: { read: async () => "{}", save: async () => {} },
		runtime: {
			prompt: async () => ({}),
			conversation: async () => ({ sessionId: "x", text: "ok" }),
		},
		publicDir,
		access: {
			allowRequest: () => true,
			authorize: (_request, operation) => {
				operations.push(operation);
				return false;
			},
		},
	});
	try {
		for (const request of [
			{ method: "GET" as const, url: "/api/editor" },
			{ method: "GET" as const, url: "/api/files/auth.json" },
			{ method: "PUT" as const, url: "/api/files/auth.json", payload: {} },
			{
				method: "POST" as const,
				url: "/api/prompt",
				payload: { prompt: "hi" },
			},
			{
				method: "POST" as const,
				url: "/rpc/conversation",
				payload: { text: "hi" },
			},
		])
			assert.equal((await app.inject(request)).statusCode, 403);
		assert.deepEqual(operations, [
			"configuration:read",
			"configuration:read",
			"configuration:write",
			"conversation",
			"conversation",
		]);
	} finally {
		await app.close();
	}
});
