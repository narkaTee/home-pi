import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
	createAgentSession,
	DefaultResourceLoader,
	ModelRuntime,
	SessionManager,
} from "@earendil-works/pi-coding-agent";
import type { ConfigStore } from "./config-store.js";

export { ConfigStore } from "./config-store.js";
export type { Profile } from "./profile.js";
export { parseProfile } from "./profile.js";

import { parseProfile } from "./profile.js";

export interface PromptRuntime {
	prompt(text: string): Promise<unknown>;
	conversation?(
		text: string,
		id?: string,
	): Promise<{ sessionId: string | undefined; text: string }>;
}

export class PiRuntime implements PromptRuntime {
	private sessions = new Map<
		string,
		{
			session: Awaited<ReturnType<typeof createAgentSession>>["session"];
			busy: boolean;
		}
	>();
	constructor(private readonly store: ConfigStore) {}

	private async createSession(profile = false) {
		const raw = JSON.parse(
			await this.store.read(profile ? "profile.json" : "settings.json"),
		);
		const settings = profile ? parseProfile(raw) : raw;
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

		if (
			profile &&
			(typeof settings.systemPrompt !== "string" ||
				!settings.systemPrompt.trim())
		)
			throw new Error("Set systemPrompt in profile.json.");
		const resourceLoader = new DefaultResourceLoader({
			agentDir: dir,
			cwd: process.cwd(),
			noExtensions: true,
			noSkills: true,
			noPromptTemplates: true,
			noThemes: true,
			noContextFiles: true,
			...(profile
				? {
						systemPromptOverride: () => settings.systemPrompt,
						appendSystemPromptOverride: () => [],
					}
				: {}),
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

		return session;
	}

	async conversation(text: string, id?: string) {
		let entry = id ? this.sessions.get(id) : undefined;
		if (id && !entry) throw new Error("SESSION_LOST");
		if (!entry) {
			if (this.sessions.size >= 100) throw new Error("SESSION_LIMIT");
			const session = await this.createSession(true);
			id = randomUUID();
			entry = { session, busy: false };
			this.sessions.set(id, entry);
		}
		if (entry.busy) throw new Error("SESSION_BUSY");
		entry.busy = true;
		try {
			await entry.session.prompt(text);
			const last = entry.session.messages.at(-1);
			if (
				last?.role === "assistant" &&
				(last.stopReason === "error" || last.stopReason === "aborted")
			)
				throw new Error(last.errorMessage || "Model request failed");
			return {
				sessionId: id,
				text: entry.session.getLastAssistantText() ?? "",
			};
		} finally {
			entry.busy = false;
		}
	}

	async prompt(text: string): Promise<unknown> {
		const session = await this.createSession();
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
