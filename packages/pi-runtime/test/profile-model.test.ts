import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, vi } from "vitest";
import { test } from "../../../test-support/fixtures.js";
import {
	createModelRuntime,
	getProfileCapabilities,
	loadProfileSettings,
	resolveProfileModel,
} from "../src/profile-model.js";

async function setup(root: string) {
	const profile = {
		profileDir: join(root, "profile"),
		cwd: join(root, "workspace"),
		sharedDir: join(root, "shared"),
	};
	const projectDir = join(profile.cwd, ".pi");
	await Promise.all(
		[profile.profileDir, projectDir, profile.sharedDir].map((dir) =>
			mkdir(dir, { recursive: true }),
		),
	);
	const sharedSettings = join(profile.sharedDir, "settings.json");
	const profileSettings = join(profile.profileDir, "settings.json");
	const projectSettings = join(projectDir, "settings.json");
	const chat = (id: string, input = ["text"]) => ({ id, input });
	const image = (id: string, input = ["text"]) => ({
		id,
		input,
		type: "image",
		api: "openrouter-images",
	});
	const provider = {
		baseUrl: "https://example.invalid/v1",
		api: "openai-completions",
	};
	await writeFile(
		join(profile.sharedDir, "models.json"),
		JSON.stringify({
			providers: {
				localtest: {
					...provider,
					apiKey: "test-key",
					models: [
						chat("chat"),
						chat("vision", ["text", "image"]),
						image("image"),
						image("image-with-reference", ["text", "image"]),
						chat("both"),
						image("both"),
					],
				},
				unconfigured: { ...provider, models: [chat("chat"), image("image")] },
			},
		}),
	);
	const signal = new AbortController().signal;
	const runtime = await createModelRuntime(profile.sharedDir, signal);
	const resolve = () =>
		resolveProfileModel(profile, loadProfileSettings(profile), runtime, signal);
	const setProfile = (id: string, providerId = "localtest") =>
		writeFile(
			profileSettings,
			JSON.stringify({ defaultProvider: providerId, defaultModel: id }),
		);
	return {
		profile,
		sharedSettings,
		profileSettings,
		projectSettings,
		signal,
		runtime,
		resolve,
		setProfile,
	};
}

test("resolveProfileModel leaves empty settings on automatic chat selection", async ({
	tempDir,
}) => {
	const { resolve, runtime } = await setup(tempDir);
	const lookup = vi.spyOn(runtime, "getModelOfType");
	assert.deepEqual(await resolve(), { status: "automatic" });
	expect(lookup).not.toHaveBeenCalled();
});

test.for([
	{ missing: "model", settings: { defaultProvider: "localtest" } },
	{ missing: "provider", settings: { defaultModel: "chat" } },
])(
	"resolveProfileModel rejects settings missing the $missing",
	async ({ settings }, { tempDir }) => {
		const { profileSettings, resolve } = await setup(tempDir);
		await writeFile(profileSettings, JSON.stringify(settings));
		assert.deepEqual(await resolve(), { status: "unavailable" });
	},
);

test("resolveProfileModel applies project, profile, and shared settings in that order", async ({
	tempDir,
}) => {
	const { sharedSettings, profileSettings, projectSettings, resolve } =
		await setup(tempDir);
	await writeFile(
		sharedSettings,
		JSON.stringify({ defaultProvider: "localtest", defaultModel: "chat" }),
	);
	const model = async () => {
		const resolved = await resolve();
		assert.equal(resolved.status, "chat");
		return resolved.model.id;
	};
	assert.equal(await model(), "chat");
	await writeFile(profileSettings, JSON.stringify({ defaultModel: "vision" }));
	assert.equal(await model(), "vision");
	await writeFile(projectSettings, JSON.stringify({ defaultModel: "chat" }));
	assert.equal(await model(), "chat");
});

test("resolveProfileModel selects an available image model by its exact ID", async ({
	tempDir,
}) => {
	const { resolve, setProfile } = await setup(tempDir);
	await setProfile("image-with-reference");
	const result = await resolve();
	assert.equal(result.status, "image");
	assert.equal(result.model.id, "image-with-reference");
	assert.deepEqual(result.model.input, ["text", "image"]);
});

test("resolveProfileModel does not substitute other models for an unknown or unauthenticated model", async ({
	tempDir,
}) => {
	const { runtime, resolve, setProfile } = await setup(tempDir);
	await setProfile("missing");
	assert.deepEqual(await resolve(), { status: "unavailable" });
	for (const type of ["chat", "image"] as const) {
		assert.ok(runtime.getModelOfType(type, "unconfigured", type));
		await setProfile(type, "unconfigured");
		assert.deepEqual(await resolve(), { status: "unavailable" });
	}
});

test("resolveProfileModel reports a model ID in both catalogs as ambiguous", async ({
	tempDir,
}) => {
	const { resolve, setProfile } = await setup(tempDir);
	await setProfile("both");
	assert.deepEqual(await resolve(), { status: "ambiguous" });
});

test("resolveProfileModel refreshes Radius before looking in its catalog", async ({
	tempDir,
}) => {
	const { resolve, runtime, setProfile, signal } = await setup(tempDir);
	await setProfile("missing", "radius");
	const refresh = vi.spyOn(runtime, "refresh").mockImplementation(async () => ({
		aborted: false,
		errors: {},
	}));
	const lookup = vi.spyOn(runtime, "getModelOfType").mockImplementation(() => {
		expect(refresh).toHaveBeenCalledTimes(1);
		return undefined;
	});
	assert.deepEqual(await resolve(), { status: "unavailable" });
	expect(refresh).toHaveBeenCalledExactlyOnceWith({
		providers: ["radius"],
		allowNetwork: true,
		signal,
	});
	expect(lookup).toHaveBeenCalledTimes(2);
	expect(lookup).toHaveBeenNthCalledWith(1, "chat", "radius", "missing");
	expect(lookup).toHaveBeenNthCalledWith(2, "image", "radius", "missing");
});

test.for([
	{ value: "{", error: /Invalid JSON/ },
	{ value: "[]", error: /Expected a JSON object/ },
	{
		value: '{"defaultProvider":17}',
		error: /defaultProvider.*non-empty string/,
	},
	{ value: '{"defaultModel":" "}', error: /defaultModel.*non-empty string/ },
])(
	"resolveProfileModel rejects invalid shared settings: $value",
	async ({ value, error }, { tempDir }) => {
		const { sharedSettings, resolve } = await setup(tempDir);
		await writeFile(sharedSettings, value);
		await expect(resolve()).rejects.toThrow(error);
	},
);

test("resolveProfileModel surfaces invalid profile settings", async ({
	tempDir,
}) => {
	const { profileSettings, resolve } = await setup(tempDir);
	await writeFile(profileSettings, "{");
	await expect(resolve()).rejects.toThrow();
});

test("getProfileCapabilities reports automatic chat without promising image input", async ({
	tempDir,
}) => {
	const { profile } = await setup(tempDir);
	assert.deepEqual(await getProfileCapabilities(profile), {
		status: "ready",
		capabilities: { chat: true, generateImage: false, imageInput: false },
	});
});

test.for([
	{ id: "chat", chat: true, generateImage: false, imageInput: false },
	{ id: "vision", chat: true, generateImage: false, imageInput: true },
	{ id: "image", chat: false, generateImage: true, imageInput: false },
	{
		id: "image-with-reference",
		chat: false,
		generateImage: true,
		imageInput: true,
	},
])(
	"getProfileCapabilities maps capabilities for $id",
	async ({ id, chat, generateImage, imageInput }, { tempDir }) => {
		const { profile, setProfile } = await setup(tempDir);
		await setProfile(id);
		assert.deepEqual(await getProfileCapabilities(profile), {
			status: "ready",
			model: { provider: "localtest", id },
			capabilities: { chat, generateImage, imageInput },
		});
	},
);

test("getProfileCapabilities returns no capabilities for ambiguous or unavailable models", async ({
	tempDir,
}) => {
	const { profile, setProfile } = await setup(tempDir);
	await setProfile("both");
	assert.deepEqual(await getProfileCapabilities(profile), {
		status: "ambiguous",
	});
	await setProfile("missing");
	assert.deepEqual(await getProfileCapabilities(profile), {
		status: "unavailable",
	});
});
