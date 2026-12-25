import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { generateProfileImage } from "@home-pi/pi-runtime";
import { createPiServices, createServer } from "../src/index.js";
import { test as base } from "./fixtures.js";

const test = base.extend("capabilityApp", async ({ store }, { onCleanup }) => {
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
	onCleanup(() => app.close());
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
	return { app, services, path, capabilities, settings };
});

test("discovers catalog capabilities for the effective profile model", async ({
	capabilityApp: { app, path, capabilities, settings },
}) => {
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

test("validates image profile links and preserves a missing target on rename", async ({
	store,
	capabilityApp: { app },
}) => {
	const image = await store.createProfile("Images");
	const chat = await store.createProfile("Another chat");
	await writeFile(
		join(store.profileDir(image.id), "settings.json"),
		JSON.stringify({ defaultModel: "image-model" }),
	);
	const update = (payload: object) =>
		app.inject({ method: "PUT", url: "/api/profiles/default", payload });
	for (const target of ["default", chat.id, "missing"]) {
		assert.equal(
			(await update({ name: "Default", imageGenerationProfileId: target }))
				.statusCode,
			400,
		);
	}
	const linked = await update({
		name: "Default",
		imageGenerationProfileId: image.id,
	});
	assert.equal(linked.statusCode, 200);
	assert.equal(linked.json().imageGenerationProfileId, image.id);
	await store.deleteProfile(image.id);
	assert.deepEqual((await update({ name: "Renamed" })).json(), {
		id: "default",
		name: "Renamed",
		imageGenerationProfileId: image.id,
	});
	assert.deepEqual(
		(await update({ name: "Renamed", imageGenerationProfileId: null })).json(),
		{ id: "default", name: "Renamed" },
	);
	assert.deepEqual(
		(await app.inject("/api/profiles/default/settings")).json(),
		{ defaultTools: [] },
	);
});

test("prevents fallback to a chat model for a non-chat configuration", async ({
	store,
	capabilityApp: { services, settings },
}) => {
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
