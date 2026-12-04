import { unlink } from "node:fs/promises";
import {
	createSession,
	findSessionPath,
	listSessions,
	type PiSession,
} from "@home-pi/pi-runtime";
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
	private readonly listeners = new Set<
		(event: {
			type: string;
			profileId: string;
			sessionId: string;
			event?: unknown;
		}) => void
	>();
	private emit(event: {
		type: string;
		profileId: string;
		sessionId: string;
		event?: unknown;
	}) {
		for (const listener of this.listeners) listener(event);
	}
	subscribe(
		listener: (event: {
			type: string;
			profileId: string;
			sessionId: string;
			event?: unknown;
		}) => void,
	) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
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
	async createSession(profileId: string) {
		this.beginProfile(profileId);
		try {
			if (this.sessions.size >= 100) throw new Error("SESSION_LIMIT");
			const session = await this.createProfileSession(profileId);
			const sessionId = session.sessionId;
			this.sessions.set(sessionId, { session, busy: false, profileId });
			session.subscribe((event) =>
				this.emit({ type: "session_event", profileId, sessionId, event }),
			);
			this.emit({ type: "session_created", profileId, sessionId });
			return { profileId, sessionId };
		} finally {
			this.endProfile(profileId);
		}
	}
	async listSessions(profileId: string) {
		await this.store.getProfile(profileId);
		const persisted = await listSessions({
			profileDir: this.store.profileDir(profileId),
			cwd: this.cwd,
		});
		const result = new Map(
			persisted.map((item) => [
				item.id,
				{ profileId, sessionId: item.id, name: item.name, busy: false },
			]),
		);
		for (const [sessionId, entry] of this.sessions)
			if (entry.profileId === profileId)
				result.set(sessionId, {
					profileId,
					sessionId,
					name: result.get(sessionId)?.name,
					busy: entry.busy,
				});
		return [...result.values()];
	}
	async openSession(profileId: string, sessionId: string) {
		this.beginProfile(profileId);
		try {
			let entry = this.sessions.get(sessionId);
			if (entry && entry.profileId !== profileId)
				throw new Error("SESSION_LOST");
			if (!entry) {
				if (this.sessions.size >= 100) throw new Error("SESSION_LIMIT");
				const key = `${profileId}:${sessionId}`;
				if (this.openingSessions.has(key)) throw new Error("SESSION_BUSY");
				this.openingSessions.add(key);
				try {
					const session = await this.createProfileSession(profileId, {
						sessionId,
					});
					entry = { session, busy: false, profileId };
					this.sessions.set(sessionId, entry);
					session.subscribe((event) =>
						this.emit({ type: "session_event", profileId, sessionId, event }),
					);
				} finally {
					this.openingSessions.delete(key);
				}
			}
			return {
				profileId,
				sessionId,
				busy: entry.busy,
				messages: entry.session.messages,
			};
		} finally {
			this.endProfile(profileId);
		}
	}
	async startTurn(profileId: string, sessionId: string, text: string) {
		if (!text.trim()) throw new Error("INVALID_INPUT");
		await this.openSession(profileId, sessionId);
		const entry = this.sessions.get(sessionId);
		if (!entry || entry.profileId !== profileId)
			throw new Error("SESSION_LOST");
		if (entry.busy) throw new Error("SESSION_BUSY");
		this.beginProfile(profileId);
		entry.busy = true;
		this.emit({ type: "session_updated", profileId, sessionId });
		void entry.session
			.prompt(text)
			.catch((error) =>
				this.emit({
					type: "session_error",
					profileId,
					sessionId,
					event: String(error),
				}),
			)
			.finally(() => {
				entry.busy = false;
				this.endProfile(profileId);
				this.emit({ type: "session_updated", profileId, sessionId });
			});
	}
	async abortSession(profileId: string, sessionId: string) {
		const entry = this.sessions.get(sessionId);
		if (!entry || entry.profileId !== profileId)
			throw new Error("SESSION_LOST");
		await entry.session.abort();
	}
	async deleteSession(profileId: string, sessionId: string) {
		this.beginProfile(profileId);
		try {
			if (this.openingSessions.has(`${profileId}:${sessionId}`))
				throw new Error("SESSION_BUSY");
			const entry = this.sessions.get(sessionId);
			if (entry && entry.profileId !== profileId)
				throw new Error("SESSION_LOST");
			if (entry?.busy) throw new Error("SESSION_BUSY");
			await this.store.getProfile(profileId);
			const path = findSessionPath(
				{ profileDir: this.store.profileDir(profileId), cwd: this.cwd },
				sessionId,
			);
			if (!entry && !path) throw new Error("SESSION_LOST");
			if (entry) {
				entry.session.dispose();
				this.sessions.delete(sessionId);
			}
			if (path) await unlink(path);
			this.emit({ type: "session_deleted", profileId, sessionId });
		} finally {
			this.endProfile(profileId);
		}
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
