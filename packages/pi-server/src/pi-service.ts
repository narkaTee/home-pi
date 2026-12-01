import { createSession, type PiSession } from "@home-pi/pi-runtime";
import type { DirectoryConfigStore } from "./config-store.js";

export interface PromptRuntime {
	prompt(text: string, profileId?: string): Promise<unknown>;
	deleteProfile?(id: string): Promise<void>;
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
	private readonly activeProfiles = new Map<string, number>();
	private readonly deletingProfiles = new Set<string>();
	private readonly openingSessions = new Set<string>();
	constructor(
		private readonly store: DirectoryConfigStore,
		private readonly cwd: string,
		private readonly sessionFactory: typeof createSession = createSession,
	) {}
	private beginProfile(id: string) {
		if (this.deletingProfiles.has(id)) throw new Error("PROFILE_BUSY");
		this.activeProfiles.set(id, (this.activeProfiles.get(id) ?? 0) + 1);
	}
	private endProfile(id: string) {
		const count = (this.activeProfiles.get(id) ?? 1) - 1;
		if (count) this.activeProfiles.set(id, count);
		else this.activeProfiles.delete(id);
	}
	async deleteProfile(id: string) {
		if (id === "default") throw new Error("Cannot delete default profile");
		if (this.deletingProfiles.has(id) || this.activeProfiles.has(id))
			throw new Error("PROFILE_BUSY");
		this.deletingProfiles.add(id);
		try {
			await this.store.getProfile(id);
			for (const [sessionId, entry] of this.sessions) {
				if (entry.profileId === id) {
					entry.session.dispose();
					this.sessions.delete(sessionId);
				}
			}
			await this.store.deleteProfile(id);
		} finally {
			this.deletingProfiles.delete(id);
		}
	}
	private async createProfileSession(
		id: string,
		options?: { sessionId?: string },
	) {
		await this.store.getProfile(id);
		return this.sessionFactory(
			{
				profileDir: this.store.profileDir(id),
				sharedDir: this.store.sharedDir,
				cwd: this.cwd,
			},
			options,
		);
	}
	async conversation(text: string, id?: string, profileId?: string) {
		const selected =
			profileId ??
			(id ? this.sessions.get(id)?.profileId : undefined) ??
			"default";
		this.beginProfile(selected);
		try {
			let entry = id ? this.sessions.get(id) : undefined;
			if (entry && profileId && profileId !== entry.profileId)
				throw new Error("SESSION_PROFILE_MISMATCH");
			if (!entry) {
				if (this.sessions.size >= 100) throw new Error("SESSION_LIMIT");
				const opening = id ? `${selected}:${id}` : undefined;
				if (opening && this.openingSessions.has(opening))
					throw new Error("SESSION_BUSY");
				if (opening) this.openingSessions.add(opening);
				try {
					const session = await this.createProfileSession(selected, {
						sessionId: id,
					});
					id = session.sessionId;
					entry = { session, busy: false, profileId: selected };
					this.sessions.set(id, entry);
				} finally {
					if (opening) this.openingSessions.delete(opening);
				}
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
		} finally {
			this.endProfile(selected);
		}
	}
	async prompt(text: string, profileId = "default"): Promise<unknown> {
		this.beginProfile(profileId);
		try {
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
		} finally {
			this.endProfile(profileId);
		}
	}
}
