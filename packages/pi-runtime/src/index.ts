import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
	createAgentSession,
	DefaultResourceLoader,
	ModelRuntime,
	SessionManager,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";

export {
	type PackageAction,
	PackageRequestError,
	type PackageScope,
	profilePackageManager,
} from "./profile-packages.js";

export interface RuntimeResources {
	profileDir: string;
	sharedDir: string;
	cwd: string;
}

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
export async function listSessions(
	resources: Pick<RuntimeResources, "profileDir">,
) {
	const sessionDir = join(resources.profileDir, "sessions");
	// The profile directory already scopes history. Keep sessions visible
	// after moving from the old shared cwd to a private workspace.
	return SessionManager.listAll(sessionDir);
}

export async function findSessionPath(
	resources: Pick<RuntimeResources, "profileDir" | "cwd">,
	sessionId: string,
) {
	const sessionDir = join(resources.profileDir, "sessions");
	return (
		SessionManager.findById(resources.cwd, sessionId, sessionDir) ??
		(await listSessions(resources)).find((session) => session.id === sessionId)
			?.path
	);
}

export async function createSession(
	resources: RuntimeResources,
	options: { sessionId?: string } = {},
): Promise<PiSession> {
	const { profileDir, sharedDir, cwd } = resources;
	const defaults = await sharedModelDefaults(sharedDir);
	const modelRuntime = await ModelRuntime.create({
		authPath: join(sharedDir, "auth.json"),
		modelsPath: join(sharedDir, "models.json"),
	});
	// The configured workspace is trusted: Pi may load its project resources.
	const settingsManager = SettingsManager.create(cwd, profileDir, {
		projectTrusted: true,
	});
	const resourceLoader = new DefaultResourceLoader({
		cwd,
		agentDir: profileDir,
		settingsManager,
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
		const path = await findSessionPath(resources, options.sessionId);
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
