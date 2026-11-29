import { randomUUID } from "node:crypto";
import {
	createSession,
	type PiSession,
	type RuntimeResources,
} from "@home-pi/pi-runtime";
import type { DirectoryConfigStore } from "./config-store.js";

export interface PromptRuntime {
	prompt(text: string, profileId?: string): Promise<unknown>;
	conversation?(
		text: string,
		id?: string,
		profileId?: string,
	): Promise<{ sessionId: string | undefined; text: string }>;
}

export class PiService implements PromptRuntime {
	private sessions = new Map<
		string,
		{ session: PiSession; busy: boolean; profileId: string }
	>();
	constructor(
		private readonly store: DirectoryConfigStore,
		private readonly cwd: string,
		private readonly sessionFactory: (
			resources: RuntimeResources,
		) => Promise<PiSession> = createSession,
	) {}
	private async createProfileSession(id: string) {
		await this.store.getProfile(id);
		return this.sessionFactory({
			profileDir: this.store.profileDir(id),
			sharedDir: this.store.sharedDir,
			cwd: this.cwd,
		});
	}
	async conversation(text: string, id?: string, profileId?: string) {
		let entry = id ? this.sessions.get(id) : undefined;
		if (id && !entry) throw new Error("SESSION_LOST");
		if (entry && profileId && profileId !== entry.profileId)
			throw new Error("SESSION_PROFILE_MISMATCH");
		if (!entry) {
			if (this.sessions.size >= 100) throw new Error("SESSION_LIMIT");
			const selected = profileId ?? "default";
			const session = await this.createProfileSession(selected);
			id = randomUUID();
			entry = { session, busy: false, profileId: selected };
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
	async prompt(text: string, profileId = "default"): Promise<unknown> {
		const session = await this.createProfileSession(profileId);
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
