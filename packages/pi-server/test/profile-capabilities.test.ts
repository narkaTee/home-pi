import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateProfileImage } from "@home-pi/pi-runtime";
import { type TestContext, test } from "vitest";
import {
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "../src/index.js";

async function setup(t: TestContext) {
	const data = await mkdtemp(join(tmpdir(), "pi-capabilities-"));
	const cleanup = () => rm(data, { force: true, recursive: true });
	let close: (() => Promise<void>) | undefined;
	t.onTestFinished(async () => {
		try {
			await close?.();
		} finally {
			await cleanup();
		}
	});
	const store = new DirectoryConfigStore(data);
	await store.init();
	await store.save("models.json", {
		providers: {
			localtest: {
				baseUrl: "http://localhost:12345/v1",
				api: "openai-completions",
				apiKey: "unused",
				models: [
					{ id: "chat-model", input: ["text", "image"] },
					{
						id: "image-model",
						type: "image",
						api: "openrouter-images",
						input: ["text"],
					},
					{ id: "both", input: ["text"] },
					{
						id: "both",
						type: "image",
						api: "openrouter-images",
						input: ["text", "image"],
					},
				],
			},
		},
	});
	const services = createPiServices(store);
	const app = await createServer({
		store,
		...services,
		access: {
			allowRequest: () => true,
			authorize: (req, operation) =>
				operation !== "configuration:read" ||
				req.headers["x-no-editor"] !== "1",
		},
	});
	close = () => app.close();
	await store.save("shared-settings.json", {
		defaultProvider: "localtest",
		defaultModel: "chat-model",
	});
	const path = "/api/profiles/default/capabilities";
	const capabilities = async () => (await app.inject(path)).json();
	const settings = (id: string) =>
		writeFile(
			join(store.profileDir("default"), "settings.json"),
			JSON.stringify({ defaultModel: id, defaultTools: [] }),
		);
	return { app, store, services, path, capabilities, settings };
}

test("discovers catalog capabilities for the effective profile model", async (t) => {
	const { app, path, capabilities, settings } = await setup(t);
	assert.equal(
		(await app.inject({ url: path, headers: { "x-no-editor": "1" } }))
			.statusCode,
		403,
	);
	assert.equal(
		(await app.inject("/api/profiles/missing/capabilities")).statusCode,
		404,
	);
	assert.deepEqual(await capabilities(), {
		status: "ready",
		model: { provider: "localtest", id: "chat-model" },
		capabilities: { chat: true, generateImage: false, imageInput: true },
	});
	await settings("image-model");
	assert.deepEqual(await capabilities(), {
		status: "ready",
		model: { provider: "localtest", id: "image-model" },
		capabilities: { chat: false, generateImage: true, imageInput: false },
	});
	await settings("both");
	assert.deepEqual(await capabilities(), { status: "ambiguous" });
	await settings("unknown-model");
	assert.deepEqual(await capabilities(), { status: "unavailable" });
});

test("prevents fallback to a chat model for a non-chat configuration", async (t) => {
	const { store, services, settings } = await setup(t);
	await settings("image-model");
	await assert.rejects(
		services.sessions.createSession("default"),
		/CHAT_MODEL_REQUIRED/,
	);
	await assert.rejects(
		generateProfileImage(
			await store.resolveProfile("default"),
			"Draw",
			[{ type: "image", mimeType: "image/png", data: "YQ==" }],
			AbortSignal.timeout(1000),
		),
		/IMAGE_INPUT_UNSUPPORTED/,
	);
	await settings("both");
	await assert.rejects(
		services.sessions.createSession("default"),
		/MODEL_AMBIGUOUS/,
	);
	await settings("unknown-model");
	await assert.rejects(
		services.sessions.createSession("default"),
		/MODEL_UNAVAILABLE/,
	);
});
