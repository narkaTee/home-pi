import { existsSync } from "node:fs";
import { mkdir, unlink } from "node:fs/promises";
import {
	createSession,
	findSessionPath,
	listSessions,
	type PackageAction,
	type PackageScope,
	type PiSession,
	profilePackageManager,
} from "@home-pi/pi-runtime";
import type { DirectoryConfigStore } from "./config-store.js";

export interface PromptRuntime {
	prompt(text: string, profileId?: string): Promise<unknown>;
	deleteProfile?(id: string): Promise<void>;
	listPackages?: PiService["listPackages"];
	changePackage?: PiService["changePackage"];
	conversation?(
		text: string,
		id?: string,
		profileId?: string,
	): Promise<{ sessionId: string | undefined; text: string }>;
}

export interface SessionEvent {
	type:
		| "session_event"
		| "session_created"
		| "session_updated"
		| "session_deleted"
		| "profile_deleted"
		| "session_error"
		| "turn_finished";
	profileId: string;
	sessionId?: string;
	busy?: boolean;
	event?: unknown;
}

const SESSION_IDLE_MS = 10 * 60 * 1000;

interface LoadedSession {
	session: PiSession;
	busy: boolean;
	profileId: string;
	idleTimer?: ReturnType<typeof setTimeout>;
}

export class PiService implements PromptRuntime {
	private sessions = new Map<string, LoadedSession>();
	private readonly listeners = new Set<(event: SessionEvent) => void>();
	private emit(event: SessionEvent) {
		for (const listener of this.listeners) listener(event);
	}
	subscribe(listener: (event: SessionEvent) => void) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
	private readonly activeProfiles = new Map<string, number>();
	private readonly changingPackages = new Set<string>();
	private readonly deletingProfiles = new Set<string>();
	private readonly openingSessions = new Set<string>();
	private readonly deletingSessions = new Set<string>();
	constructor(
		private readonly store: DirectoryConfigStore,
		private readonly sharedCwd?: string,
		private readonly sessionFactory: typeof createSession = createSession,
		private readonly localPackageRoot?: string,
	) {}
	private unload(key: string, entry: LoadedSession) {
		clearTimeout(entry.idleTimer);
		this.sessions.delete(key);
		entry.session.dispose();
	}
	private scheduleEviction(key: string, entry: LoadedSession) {
		clearTimeout(entry.idleTimer);
		if (entry.busy) return;
		entry.idleTimer = setTimeout(() => {
			if (entry.busy || this.sessions.get(key) !== entry) return;
			const { profileId, session } = entry;
			if (
				this.deletingProfiles.has(profileId) ||
				this.deletingSessions.has(key)
			) {
				this.scheduleEviction(key, entry);
				return;
			}
			const persisted = session.sessionFile && existsSync(session.sessionFile);
			this.unload(key, entry);
			// An unused Pi session may not have a file and is no longer discoverable.
			if (!persisted)
				this.emit({
					type: "session_deleted",
					profileId,
					sessionId: session.sessionId,
				});
		}, SESSION_IDLE_MS);
		entry.idleTimer.unref();
	}
	private beginProfile(id: string) {
		if (
			this.deletingProfiles.has(id) ||
			this.changingPackages.has(id) ||
			(this.sharedCwd && this.changingPackages.size)
		)
			throw new Error("PROFILE_BUSY");
		this.activeProfiles.set(id, (this.activeProfiles.get(id) ?? 0) + 1);
	}
	private endProfile(id: string) {
		const count = (this.activeProfiles.get(id) ?? 1) - 1;
		if (count) this.activeProfiles.set(id, count);
		else this.activeProfiles.delete(id);
	}
	private async workspace(id: string) {
		if (this.sharedCwd) return this.sharedCwd;
		const cwd = this.store.workspaceDir(id);
		await mkdir(cwd, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
			if (error.code !== "EEXIST") throw error;
		});
		return cwd;
	}
	private async packageManager(id: string) {
		return profilePackageManager(
			await this.workspace(id),
			this.store.profileDir(id),
			this.localPackageRoot,
		);
	}
	async listPackages(id: string) {
		await this.store.getProfile(id);
		return (await this.packageManager(id)).list();
	}
	async changePackage(
		id: string,
		action: PackageAction,
		source: string,
		revision: string | undefined,
		scope: PackageScope = "profile",
	) {
		if (
			this.deletingProfiles.has(id) ||
			this.activeProfiles.has(id) ||
			this.changingPackages.has(id) ||
			(this.sharedCwd &&
				(this.activeProfiles.size || this.changingPackages.size))
		)
			throw new Error("PROFILE_BUSY");
		this.changingPackages.add(id);
		try {
			return await this.store.withProfileSettings(id, async () => {
				await this.store.checkRevision(id, revision);
				const manager = await this.packageManager(id);
				await manager.change(action, source, scope);
				return {
					settings: await this.store.readProfileSettings(id),
					packages: manager.list(),
				};
			});
		} finally {
			this.changingPackages.delete(id);
		}
	}
	async deleteProfile(id: string) {
		if (id === "default") throw new Error("Cannot delete default profile");
		if (
			this.deletingProfiles.has(id) ||
			this.activeProfiles.has(id) ||
			this.changingPackages.has(id)
		)
			throw new Error("PROFILE_BUSY");
		this.deletingProfiles.add(id);
		try {
			await this.store.getProfile(id);
			for (const [sessionId, entry] of this.sessions) {
				if (entry.profileId === id) this.unload(sessionId, entry);
			}
			await this.store.withProfileSettings(id, () =>
				this.store.deleteProfile(id),
			);
			this.emit({ type: "profile_deleted", profileId: id });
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
				cwd: await this.workspace(id),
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
			const key = `${profileId}:${sessionId}`;
			const entry = { session, busy: false, profileId };
			this.sessions.set(key, entry);
			this.scheduleEviction(key, entry);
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
		});
		const result = new Map(
			persisted.map((item) => [
				item.id,
				{ profileId, sessionId: item.id, name: item.name, busy: false },
			]),
		);
		for (const entry of this.sessions.values()) {
			const sessionId = entry.session.sessionId;
			if (entry.profileId === profileId)
				result.set(sessionId, {
					profileId,
					sessionId,
					name: result.get(sessionId)?.name,
					busy: entry.busy,
				});
		}
		return [...result.values()];
	}
	async openSession(profileId: string, sessionId: string) {
		const key = `${profileId}:${sessionId}`;
		if (this.deletingSessions.has(key)) throw new Error("SESSION_BUSY");
		this.beginProfile(profileId);
		try {
			let entry = this.sessions.get(key);
			if (entry && entry.profileId !== profileId)
				throw new Error("SESSION_LOST");
			if (!entry) {
				if (this.sessions.size >= 100) throw new Error("SESSION_LIMIT");
				if (this.openingSessions.has(key)) throw new Error("SESSION_BUSY");
				this.openingSessions.add(key);
				try {
					const session = await this.createProfileSession(profileId, {
						sessionId,
					});
					entry = { session, busy: false, profileId };
					this.sessions.set(key, entry);
					session.subscribe((event) =>
						this.emit({ type: "session_event", profileId, sessionId, event }),
					);
				} finally {
					this.openingSessions.delete(key);
				}
			}
			this.scheduleEviction(key, entry);
		} finally {
			this.endProfile(profileId);
		}
	}
	sessionSnapshot(profileId: string, sessionId: string) {
		const entry = this.sessions.get(`${profileId}:${sessionId}`);
		if (!entry) throw new Error("SESSION_LOST");
		return {
			profileId,
			sessionId,
			busy: entry.busy,
			messages: entry.session.sessionManager
				.getBranch()
				.flatMap((item) => (item.type === "message" ? [item.message] : [])),
		};
	}
	async startTurn(profileId: string, sessionId: string, text: string) {
		if (!text.trim()) throw new Error("INVALID_INPUT");
		await this.openSession(profileId, sessionId);
		const key = `${profileId}:${sessionId}`;
		const entry = this.sessions.get(key);
		if (!entry) throw new Error("SESSION_LOST");
		if (entry.busy || this.deletingSessions.has(key))
			throw new Error("SESSION_BUSY");
		this.beginProfile(profileId);
		entry.busy = true;
		clearTimeout(entry.idleTimer);
		this.emit({ type: "session_updated", profileId, sessionId, busy: true });
		void (async () => {
			let outcome: {
				status: "completed" | "failed" | "aborted";
				error?: string;
			} = { status: "completed" };
			try {
				await entry.session.prompt(text);
				const last = entry.session.messages.at(-1);
				if (last?.role === "assistant" && last.stopReason === "aborted")
					outcome = { status: "aborted" };
				else if (last?.role === "assistant" && last.stopReason === "error")
					outcome = { status: "failed", error: last.errorMessage };
			} catch (error) {
				outcome = { status: "failed", error: String(error) };
			} finally {
				entry.busy = false;
				this.scheduleEviction(key, entry);
				this.endProfile(profileId);
				this.emit({
					type: "session_updated",
					profileId,
					sessionId,
					busy: false,
				});
				this.emit({
					type: "turn_finished",
					profileId,
					sessionId,
					event: outcome,
				});
			}
		})();
	}

	async abortSession(profileId: string, sessionId: string) {
		if (
			this.deletingSessions.has(`${profileId}:${sessionId}`) ||
			this.deletingProfiles.has(profileId)
		)
			throw new Error("SESSION_BUSY");
		const entry = this.sessions.get(`${profileId}:${sessionId}`);
		if (!entry || entry.profileId !== profileId)
			throw new Error("SESSION_LOST");
		await entry.session.abort();
	}
	async deleteSession(profileId: string, sessionId: string) {
		const key = `${profileId}:${sessionId}`;
		if (this.openingSessions.has(key) || this.deletingSessions.has(key))
			throw new Error("SESSION_BUSY");
		this.beginProfile(profileId);
		this.deletingSessions.add(key);
		try {
			const entry = this.sessions.get(`${profileId}:${sessionId}`);
			if (entry && entry.profileId !== profileId)
				throw new Error("SESSION_LOST");
			if (entry?.busy) throw new Error("SESSION_BUSY");
			await this.store.getProfile(profileId);
			const path = await findSessionPath(
				{
					profileDir: this.store.profileDir(profileId),
					cwd: await this.workspace(profileId),
				},
				sessionId,
			);
			if (!entry && !path) throw new Error("SESSION_LOST");
			if (entry) this.unload(key, entry);
			if (path) await unlink(path);
			this.emit({ type: "session_deleted", profileId, sessionId });
		} finally {
			this.deletingSessions.delete(key);
			this.endProfile(profileId);
		}
	}
	async conversation(text: string, id?: string, profileId?: string) {
		const selected =
			profileId ??
			(id
				? [...this.sessions.values()].find(
						(entry) => entry.session.sessionId === id,
					)?.profileId
				: undefined) ??
			"default";
		this.beginProfile(selected);
		try {
			let entry = id ? this.sessions.get(`${selected}:${id}`) : undefined;
			if (
				!entry &&
				id &&
				[...this.sessions.values()].some(
					(item) => item.session.sessionId === id,
				)
			)
				throw new Error("SESSION_PROFILE_MISMATCH");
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
					this.sessions.set(`${selected}:${id}`, entry);
				} finally {
					if (opening) this.openingSessions.delete(opening);
				}
			}
			const key = `${selected}:${id}`;
			if (entry.busy || this.deletingSessions.has(key))
				throw new Error("SESSION_BUSY");
			entry.busy = true;
			clearTimeout(entry.idleTimer);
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
				this.scheduleEviction(key, entry);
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
