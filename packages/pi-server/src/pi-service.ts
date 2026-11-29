import { randomUUID } from "node:crypto";
import {
	createSession,
	type PiSession,
	type Profile,
	type RuntimeResources,
} from "@home-pi/pi-runtime";
import type { ConfigStore } from "./index.js";
import { parseProfile } from "./profile-validation.js";

export interface PromptRuntime {
	prompt(text: string): Promise<unknown>;
	conversation?(
		text: string,
		id?: string,
	): Promise<{ sessionId: string | undefined; text: string }>;
}

export class PiService implements PromptRuntime {
	private sessions = new Map<string, { session: PiSession; busy: boolean }>();
	constructor(
		private readonly store: ConfigStore,
		private readonly resources: RuntimeResources,
		private readonly sessionFactory: typeof createSession = createSession,
	) {}

	private async profile(conversation: boolean): Promise<Profile> {
		const raw: unknown = JSON.parse(
			await this.store.read(conversation ? "profile.json" : "settings.json"),
		);
		if (conversation) return parseProfile(raw);
		if (!raw || typeof raw !== "object" || Array.isArray(raw))
			throw new Error("Invalid settings.json");
		const settings = raw as Record<string, unknown>;
		if (
			typeof settings.defaultProvider !== "string" ||
			!settings.defaultProvider.trim() ||
			typeof settings.defaultModel !== "string" ||
			!settings.defaultModel.trim()
		)
			throw new Error("Set defaultProvider and defaultModel in settings.json.");
		return {
			defaultProvider: settings.defaultProvider,
			defaultModel: settings.defaultModel,
			tools: [],
		};
	}

	async conversation(text: string, id?: string) {
		let entry = id ? this.sessions.get(id) : undefined;
		if (id && !entry) throw new Error("SESSION_LOST");
		if (!entry) {
			if (this.sessions.size >= 100) throw new Error("SESSION_LIMIT");
			const session = await this.sessionFactory(
				await this.profile(true),
				this.resources,
			);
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
		const session = await this.sessionFactory(
			await this.profile(false),
			this.resources,
		);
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
