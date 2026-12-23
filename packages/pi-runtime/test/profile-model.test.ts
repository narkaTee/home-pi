import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test, vi } from "vitest";
import {
	createModelRuntime,
	getProfileCapabilities,
	loadProfileSettings,
	resolveProfileModel,
} from "../src/profile-model.js";

async function setup(t: TestContext) {
	const root = await mkdtemp(join(tmpdir(), "pi-profile-model-"));
	t.onTestFinished(() => rm(root, { force: true, recursive: true }));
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

test("resolveProfileModel leaves empty settings on automatic chat selection", async (t) => {
	const { resolve, runtime } = await setup(t);
	const lookup = vi.spyOn(runtime, "getModelOfType");
	t.onTestFinished(() => {
		lookup.mockRestore();
	});
	assert.deepEqual(await resolve(), { status: "automatic" });
	assert.equal(lookup.mock.calls.length, 0);
});

test("resolveProfileModel rejects incomplete settings", async (t) => {
	const { profileSettings, resolve } = await setup(t);
	for (const settings of [
		{ defaultProvider: "localtest" },
		{ defaultModel: "chat" },
	]) {
		await writeFile(profileSettings, JSON.stringify(settings));
		assert.deepEqual(await resolve(), { status: "unavailable" });
	}
});

test("resolveProfileModel applies project, profile, and shared settings in that order", async (t) => {
	const { sharedSettings, profileSettings, projectSettings, resolve } =
		await setup(t);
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

test("resolveProfileModel selects an available image model by its exact ID", async (t) => {
	const { resolve, setProfile } = await setup(t);
	await setProfile("image-with-reference");
	const result = await resolve();
	assert.equal(result.status, "image");
	assert.equal(result.model.id, "image-with-reference");
	assert.deepEqual(result.model.input, ["text", "image"]);
});

test("resolveProfileModel does not substitute other models for an unknown or unauthenticated model", async (t) => {
	const { runtime, resolve, setProfile } = await setup(t);
	await setProfile("missing");
	assert.deepEqual(await resolve(), { status: "unavailable" });
	for (const type of ["chat", "image"] as const) {
		assert.ok(runtime.getModelOfType(type, "unconfigured", type));
		await setProfile(type, "unconfigured");
		assert.deepEqual(await resolve(), { status: "unavailable" });
	}
});

test("resolveProfileModel reports a model ID in both catalogs as ambiguous", async (t) => {
	const { resolve, setProfile } = await setup(t);
	await setProfile("both");
	assert.deepEqual(await resolve(), { status: "ambiguous" });
});

test("resolveProfileModel refreshes Radius before looking in its catalog", async (t) => {
	const { resolve, runtime, setProfile, signal } = await setup(t);
	await setProfile("missing", "radius");
	const refresh = vi.spyOn(runtime, "refresh").mockImplementation(async () => ({
		aborted: false,
		errors: {},
	}));
	const lookup = vi.spyOn(runtime, "getModelOfType").mockImplementation(() => {
		assert.equal(refresh.mock.calls.length, 1);
		return undefined;
	});
	t.onTestFinished(() => {
		lookup.mockRestore();
		refresh.mockRestore();
	});
	assert.deepEqual(await resolve(), { status: "unavailable" });
	assert.deepEqual(refresh.mock.calls, [
		[{ providers: ["radius"], allowNetwork: true, signal }],
	]);
	assert.deepEqual(lookup.mock.calls, [
		["chat", "radius", "missing"],
		["image", "radius", "missing"],
	]);
});

test("resolveProfileModel surfaces invalid shared or profile settings", async (t) => {
	const { profileSettings, sharedSettings, resolve } = await setup(t);
	for (const [value, error] of [
		["{", /Invalid JSON/],
		["[]", /Expected a JSON object/],
		['{"defaultProvider":17}', /defaultProvider.*non-empty string/],
		['{"defaultModel":" "}', /defaultModel.*non-empty string/],
	] as const) {
		await writeFile(sharedSettings, value);
		await assert.rejects(resolve(), error);
	}
	await writeFile(sharedSettings, "{}");
	await writeFile(profileSettings, "{");
	await assert.rejects(resolve());
});

test("getProfileCapabilities reports automatic chat without promising image input", async (t) => {
	const { profile } = await setup(t);
	assert.deepEqual(await getProfileCapabilities(profile), {
		status: "ready",
		capabilities: { chat: true, generateImage: false, imageInput: false },
	});
});

test("getProfileCapabilities maps model types and reference image support", async (t) => {
	const { profile, setProfile } = await setup(t);
	for (const [id, chat, generateImage, imageInput] of [
		["chat", true, false, false],
		["vision", true, false, true],
		["image", false, true, false],
		["image-with-reference", false, true, true],
	] as const) {
		await setProfile(id);
		assert.deepEqual(await getProfileCapabilities(profile), {
			status: "ready",
			model: { provider: "localtest", id },
			capabilities: { chat, generateImage, imageInput },
		});
	}
});

test("getProfileCapabilities returns no capabilities for ambiguous or unavailable models", async (t) => {
	const { profile, setProfile } = await setup(t);
	await setProfile("both");
	assert.deepEqual(await getProfileCapabilities(profile), {
		status: "ambiguous",
	});
	await setProfile("missing");
	assert.deepEqual(await getProfileCapabilities(profile), {
		status: "unavailable",
	});
});
