import { join } from "node:path";
import {
	createAgentSession,
	DefaultResourceLoader,
	ModelRuntime,
	SessionManager,
} from "@earendil-works/pi-coding-agent";

export interface Profile {
	defaultProvider: string;
	defaultModel: string;
	systemPrompt?: string;
	tools: readonly string[];
}

export interface RuntimeResources {
	agentDir: string;
	cwd: string;
}

export type PiSession = Awaited<
	ReturnType<typeof createAgentSession>
>["session"];

export async function createSession(
	profile: Profile,
	resources: RuntimeResources,
): Promise<PiSession> {
	if (!Array.isArray(profile.tools) || profile.tools.length !== 0)
		throw new Error("Profile tools are not supported yet");
	const modelRuntime = await ModelRuntime.create({
		authPath: join(resources.agentDir, "auth.json"),
		modelsPath: join(resources.agentDir, "models.json"),
	});
	const model = modelRuntime.getModel(
		profile.defaultProvider,
		profile.defaultModel,
	);
	if (!model)
		throw new Error(
			`Model not found: ${profile.defaultProvider}/${profile.defaultModel}`,
		);
	const resourceLoader = new DefaultResourceLoader({
		agentDir: resources.agentDir,
		cwd: resources.cwd,
		noExtensions: true,
		noSkills: true,
		noPromptTemplates: true,
		noThemes: true,
		noContextFiles: true,
		...(profile.systemPrompt === undefined
			? {}
			: {
					systemPromptOverride: () => profile.systemPrompt,
					appendSystemPromptOverride: () => [],
				}),
	});
	await resourceLoader.reload();
	const { session } = await createAgentSession({
		agentDir: resources.agentDir,
		cwd: resources.cwd,
		modelRuntime,
		model,
		resourceLoader,
		noTools: "all",
		sessionManager: SessionManager.inMemory(),
	});
	return session;
}
