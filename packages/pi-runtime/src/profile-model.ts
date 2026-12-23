import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ModelRuntime, SettingsManager } from "@earendil-works/pi-coding-agent";
import type { Profile } from "./profile.js";

async function sharedModelDefaults(sharedDir: string) {
	const path = join(sharedDir, "settings.json");
	let content: string;
	try {
		content = await readFile(path, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
		throw error;
	}
	let value: unknown;
	try {
		value = JSON.parse(content);
	} catch {
		throw new Error(`Invalid JSON in ${path}`);
	}
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new Error(`Expected a JSON object in ${path}`);
	const settings = value as Record<string, unknown>;
	for (const key of ["defaultProvider", "defaultModel"] as const) {
		if (
			settings[key] !== undefined &&
			(typeof settings[key] !== "string" || !settings[key].trim())
		)
			throw new Error(`${key} in ${path} must be a non-empty string`);
	}
	return {
		defaultProvider: settings.defaultProvider as string | undefined,
		defaultModel: settings.defaultModel as string | undefined,
	};
}

export function createModelRuntime(sharedDir: string, signal?: AbortSignal) {
	return ModelRuntime.create({
		authPath: join(sharedDir, "auth.json"),
		modelsPath: join(sharedDir, "models.json"),
		signal,
	});
}

export function loadProfileSettings(profile: Profile) {
	return SettingsManager.create(profile.cwd, profile.profileDir, {
		projectTrusted: true,
	});
}

export async function resolveProfileModel(
	profile: Profile,
	settings: SettingsManager,
	runtime: ModelRuntime,
	signal: AbortSignal,
) {
	const errors = settings.drainErrors();
	if (errors.length) throw errors[0].error;
	const defaults = await sharedModelDefaults(profile.sharedDir);
	const provider = settings.getDefaultProvider() ?? defaults.defaultProvider;
	const id = settings.getDefaultModel() ?? defaults.defaultModel;
	if (!provider && !id) return { status: "automatic" } as const;
	if (!provider || !id) return { status: "unavailable" } as const;

	// Radius image models are discovered from the authenticated catalog.
	if (provider === "radius")
		await runtime.refresh({
			providers: [provider],
			allowNetwork: true,
			signal,
		});
	const chat = runtime.getModelOfType("chat", provider, id);
	const image = runtime.getModelOfType("image", provider, id);
	if (chat && image) return { status: "ambiguous" } as const;
	if (
		chat &&
		(await runtime.getAvailable(provider, { signal })).some(
			(model) => model.id === id,
		)
	)
		return { status: "chat", model: chat } as const;
	if (
		image &&
		(await runtime.getAvailableOfType("image", provider, { signal })).some(
			(model) => model.id === id,
		)
	)
		return { status: "image", model: image } as const;
	return { status: "unavailable" } as const;
}

export async function getProfileCapabilities(profile: Profile) {
	const signal = AbortSignal.timeout(8000);
	const runtime = await createModelRuntime(profile.sharedDir, signal);
	try {
		const resolved = await resolveProfileModel(
			profile,
			loadProfileSettings(profile),
			runtime,
			signal,
		);
		if (resolved.status === "automatic")
			return {
				status: "ready",
				capabilities: { chat: true, generateImage: false, imageInput: false },
			} as const;
		if (resolved.status !== "chat" && resolved.status !== "image")
			return { status: resolved.status } as const;
		return {
			status: "ready",
			model: { provider: resolved.model.provider, id: resolved.model.id },
			capabilities: {
				chat: resolved.status === "chat",
				generateImage: resolved.status === "image",
				imageInput: resolved.model.input.includes("image"),
			},
		} as const;
	} finally {
		await runtime.settleCredentialWrites();
	}
}
