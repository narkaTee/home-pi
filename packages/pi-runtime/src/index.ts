import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
	createAgentSession,
	DefaultResourceLoader,
	type ModelRuntime,
	SessionManager,
} from "@earendil-works/pi-coding-agent";
import type { Profile } from "./profile.js";
import {
	createModelRuntime,
	loadProfileSettings,
	resolveProfileModel,
} from "./profile-model.js";

export type { Profile } from "./profile.js";
export { getProfileCapabilities } from "./profile-model.js";
export {
	type PackageAction,
	PackageRequestError,
	type PackageScope,
	profilePackageManager,
} from "./profile-packages.js";

export type PiSession = Awaited<
	ReturnType<typeof createAgentSession>
>["session"];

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
	const runtime = await createModelRuntime(profile.sharedDir, signal);
	try {
		const resolved = await resolveProfileModel(
			profile,
			loadProfileSettings(profile),
			runtime,
			signal,
		);
		if (resolved.status === "ambiguous") throw new Error("MODEL_AMBIGUOUS");
		if (resolved.status !== "image") throw new Error("IMAGE_MODEL_UNAVAILABLE");
		const { model } = resolved;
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
	const signal = AbortSignal.timeout(8000);
	const modelRuntime = await createModelRuntime(sharedDir, signal);
	const settingsManager = loadProfileSettings(profile);
	const resolved = await resolveProfileModel(
		profile,
		settingsManager,
		modelRuntime,
		signal,
	).finally(() => modelRuntime.settleCredentialWrites());
	if (resolved.status === "image") throw new Error("CHAT_MODEL_REQUIRED");
	if (resolved.status === "ambiguous") throw new Error("MODEL_AMBIGUOUS");
	if (resolved.status === "unavailable") throw new Error("MODEL_UNAVAILABLE");
	if (resolved.status === "chat")
		settingsManager.applyOverrides({
			defaultProvider: resolved.model.provider,
			defaultModel: resolved.model.id,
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
		model:
			!options.sessionId && resolved.status === "chat"
				? resolved.model
				: undefined,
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
