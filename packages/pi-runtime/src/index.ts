import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
	createAgentSession,
	DefaultResourceLoader,
	ModelRuntime,
	SessionManager,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type { Profile } from "./profile.js";

export type { Profile } from "./profile.js";
export {
	type PackageAction,
	PackageRequestError,
	type PackageScope,
	profilePackageManager,
} from "./profile-packages.js";

export type PiSession = Awaited<
	ReturnType<typeof createAgentSession>
>["session"];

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

/** Lists Pi sessions stored under a profile without loading their runtimes. */
export async function listSessions(profile: Profile) {
	const sessionDir = join(profile.profileDir, "sessions");
	// The profile directory already scopes history. Keep sessions visible
	// after moving from the old shared cwd to a private workspace.
	return SessionManager.listAll(sessionDir);
}

export async function findSessionPath(profile: Profile, sessionId: string) {
	const sessionDir = join(profile.profileDir, "sessions");
	return (
		SessionManager.findById(profile.cwd, sessionId, sessionDir) ??
		(await listSessions(profile)).find((session) => session.id === sessionId)
			?.path
	);
}

export type { TurnTool, TurnToolResult, TurnTools } from "./turn-tools.js";

import { createTurnToolExtension, type TurnTools } from "./turn-tools.js";

const turnToolExtensions = new WeakMap<
	PiSession,
	ReturnType<typeof createTurnToolExtension>
>();

export function installTurnTools(session: PiSession, tools: TurnTools) {
	const extension = turnToolExtensions.get(session);
	if (!extension) throw new Error("Turn tools are unavailable");
	return extension.install(tools);
}

type ImageInput = Extract<
	Parameters<ModelRuntime["generateImages"]>[1]["input"][number],
	{ type: "image" }
>;
const imageSessionKind = "image-generation" as const;
const kindEntry = "home-pi:session-kind";
const resultEntry = "home-pi:image-result";

function createModelRuntime(sharedDir: string, signal?: AbortSignal) {
	return ModelRuntime.create({
		authPath: join(sharedDir, "auth.json"),
		modelsPath: join(sharedDir, "models.json"),
		signal,
	});
}

export async function createImageSession(
	profile: Profile,
	text: string,
	images: ImageInput[],
) {
	const sessionDir = join(profile.profileDir, "sessions");
	await mkdir(sessionDir, { recursive: true, mode: 0o700 });
	const manager = SessionManager.create(profile.cwd, sessionDir);
	manager.appendCustomEntry(kindEntry, { kind: imageSessionKind });
	manager.appendMessage({
		role: "user",
		content: [{ type: "text", text }, ...images],
		timestamp: Date.now(),
	});
	return {
		sessionId: manager.getSessionId(),
		snapshot: () => imageSessionSnapshot(manager.getBranch()),
		saveResult(image: ImageInput | string, model?: string) {
			const content =
				typeof image === "string"
					? [{ type: "text" as const, text: image }]
					: [image];
			manager.appendCustomMessageEntry(
				resultEntry,
				content,
				true,
				model ? { model } : undefined,
			);
			return { role: "Image result", content };
		},
	};
}

export async function readImageSession(profile: Profile, sessionId: string) {
	const path = await findSessionPath(profile, sessionId);
	if (!path) return;
	const manager = SessionManager.open(
		path,
		join(profile.profileDir, "sessions"),
		profile.cwd,
	);
	const branch = manager.getBranch();
	const marker = branch[0];
	if (
		marker?.type !== "custom" ||
		marker.customType !== kindEntry ||
		(marker.data as { kind?: string } | undefined)?.kind !== imageSessionKind
	)
		return;
	return imageSessionSnapshot(branch);
}

function imageSessionSnapshot(branch: ReturnType<SessionManager["getBranch"]>) {
	return {
		kind: imageSessionKind,
		messages: branch.flatMap<{ role: string; content?: unknown }>((entry) => {
			if (entry.type === "message") return [entry.message];
			if (entry.type === "custom_message" && entry.customType === resultEntry)
				return [{ role: "Image result", content: entry.content }];
			return [];
		}),
	};
}

export async function generateProfileImage(
	profile: Profile,
	text: string,
	images: ImageInput[],
	signal: AbortSignal,
) {
	const settings = SettingsManager.create(profile.cwd, profile.profileDir, {
		projectTrusted: true,
	});
	const errors = settings.drainErrors();
	if (errors.length) throw errors[0].error;
	// Require a configured image model, rather than inheriting the shared chat default.
	const provider = settings.getDefaultProvider();
	const modelId = settings.getDefaultModel();
	if (!provider || !modelId) throw new Error("IMAGE_MODEL_UNAVAILABLE");
	const runtime = await createModelRuntime(profile.sharedDir, signal);
	try {
		// Radius image models are discovered from the authenticated catalog.
		if (provider === "radius")
			await runtime.refresh({
				providers: [provider],
				allowNetwork: true,
				signal,
			});
		const models = await runtime.getAvailableOfType("image", provider, {
			signal,
		});
		const model = models.find(({ id }) => id === modelId);
		if (!model) throw new Error("IMAGE_MODEL_UNAVAILABLE");
		if (images.length && !model.input.includes("image"))
			throw new Error("IMAGE_INPUT_UNSUPPORTED");
		const result = await runtime.generateImages(
			model,
			{
				input: [{ type: "text", text }, ...images],
			},
			{ signal },
		);
		const image = result.output.find((part) => part.type === "image");
		if (result.stopReason !== "stop" || !image?.data)
			throw new Error("IMAGE_GENERATION_FAILED");
		return { model: result.model, image };
	} finally {
		await runtime.settleCredentialWrites();
	}
}

export async function createSession(
	profile: Profile,
	options: { sessionId?: string } = {},
): Promise<PiSession> {
	const { profileDir, sharedDir, cwd } = profile;
	const defaults = await sharedModelDefaults(sharedDir);
	const modelRuntime = await createModelRuntime(sharedDir);
	// The configured workspace is trusted: Pi may load its project resources.
	const settingsManager = SettingsManager.create(cwd, profileDir, {
		projectTrusted: true,
	});
	const turnTools = createTurnToolExtension();
	const resourceLoader = new DefaultResourceLoader({
		cwd,
		agentDir: profileDir,
		settingsManager,
		extensionFactories: [turnTools.factory],
	});
	await resourceLoader.reload();
	const errors = settingsManager.drainErrors();
	if (errors.length) throw errors[0].error;
	// Apply only missing model fields after Pi merges profile and project settings.
	settingsManager.applyOverrides({
		...(settingsManager.getDefaultProvider() === undefined &&
		defaults.defaultProvider !== undefined
			? { defaultProvider: defaults.defaultProvider }
			: {}),
		...(settingsManager.getDefaultModel() === undefined &&
		defaults.defaultModel !== undefined
			? { defaultModel: defaults.defaultModel }
			: {}),
	});
	const extensionErrors = resourceLoader.getExtensions().errors;
	if (extensionErrors.length)
		throw new Error(
			`Extension load failed: ${extensionErrors.map((error) => String(error.error)).join(", ")}`,
		);
	const sessionDir = join(profileDir, "sessions");
	await mkdir(sessionDir, { recursive: true, mode: 0o700 });
	let sessionManager: SessionManager;
	if (options.sessionId) {
		const path = await findSessionPath(profile, options.sessionId);
		if (!path) throw new Error("SESSION_LOST");
		sessionManager = SessionManager.open(path, sessionDir, cwd);
	} else sessionManager = SessionManager.create(cwd, sessionDir);
	const { session } = await createAgentSession({
		cwd,
		agentDir: profileDir,
		modelRuntime,
		settingsManager,
		resourceLoader,
		sessionManager,
	});
	try {
		await session.bindExtensions({});
		turnToolExtensions.set(session, turnTools);
		return session;
	} catch (error) {
		await disposeSession(session).catch(() => {});
		throw error;
	}
}

/** Let extensions release external resources before invalidating their context. */
export async function disposeSession(session: PiSession) {
	try {
		const runner = session.extensionRunner;
		if (runner?.hasHandlers("session_shutdown")) {
			await runner.emit({ type: "session_shutdown", reason: "quit" });
		}
	} finally {
		session.dispose();
	}
}
