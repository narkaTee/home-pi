import { join } from "node:path";
import {
	createAgentSession,
	DefaultResourceLoader,
	ModelRuntime,
	SessionManager,
} from "@earendil-works/pi-coding-agent";
import type { ConfigStore } from "./config-store.js";

export interface PromptRuntime {
	prompt(text: string): Promise<unknown>;
}

export class PiRuntime implements PromptRuntime {
	constructor(private readonly store: ConfigStore) {}

	async prompt(text: string): Promise<unknown> {
		const settings = JSON.parse(await this.store.read("settings.json"));
		const dir = this.store.dir;
		const modelRuntime = await ModelRuntime.create({
			authPath: join(dir, "auth.json"),
			modelsPath: join(dir, "models.json"),
		});

		if (
			typeof settings.defaultProvider !== "string" ||
			!settings.defaultProvider ||
			typeof settings.defaultModel !== "string" ||
			!settings.defaultModel
		)
			throw new Error("Set defaultProvider and defaultModel in settings.json.");

		const model = modelRuntime.getModel(
			settings.defaultProvider,
			settings.defaultModel,
		);

		if (!model)
			throw new Error(
				"Model not found. Configure it in models.json or settings.json.",
			);

		const resourceLoader = new DefaultResourceLoader({
			agentDir: dir,
			cwd: process.cwd(),
			noExtensions: true,
			noSkills: true,
			noPromptTemplates: true,
			noThemes: true,
			noContextFiles: true,
		});
		await resourceLoader.reload();

		const { session } = await createAgentSession({
			agentDir: dir,
			modelRuntime,
			model,
			resourceLoader,
			noTools: "all",
			sessionManager: SessionManager.inMemory(),
		});

		try {
			const events: unknown[] = [];
			const unsubscribe = session.subscribe((event) => events.push(event));

			try {
				await session.prompt(text);
				return { messages: session.messages, events };
			} catch (error) {
				return {
					messages: session.messages,
					events,
					error: error instanceof Error ? error.message : String(error),
				};
			} finally {
				unsubscribe();
			}
		} finally {
			session.dispose();
		}
	}
}
