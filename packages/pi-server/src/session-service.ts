import { existsSync } from "node:fs";
import { rm, unlink } from "node:fs/promises";
import {
	createImageSession,
	createSession,
	disposeSession,
	findSessionPath,
	generateProfileImage,
	installTurnOptions,
	listSessions,
	type PiSession,
	readImageSession,
	type TurnTools,
} from "@home-pi/pi-runtime";
import { withChatImageTool } from "./chat-image-tool.js";
import type { ConfigStore } from "./config-store/index.js";
import type { ProfileActivity } from "./profile-activity.js";
import {
	readSessionImage,
	saveSessionImage,
	sessionFilesDir,
} from "./session-files.js";

export type TurnImage = NonNullable<
	NonNullable<Parameters<PiSession["prompt"]>[1]>["images"]
>[number];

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
	turn?: Promise<void>;
}

async function cleanupErrors(tasks: Iterable<Promise<void>>) {
	const results = await Promise.allSettled(tasks);
	return results.flatMap((result) =>
		result.status === "rejected" ? [result.reason] : [],
	);
}

function checkCleanup(errors: unknown[]) {
	if (errors.length)
		throw new AggregateError(errors, "Session shutdown failed");
}

export class SessionService {
	private readonly sessions = new Map<string, LoadedSession>();
	private readonly imageTasks = new Map<
		string,
		{
			controller: AbortController;
			task: Promise<unknown>;
			snapshot: Awaited<ReturnType<typeof createImageSession>>["snapshot"];
		}
	>();
	private readonly listeners = new Set<(event: SessionEvent) => void>();
	private readonly openingSessions = new Set<string>();
	private readonly deletingSessions = new Set<string>();
	private readonly loading = new Set<Promise<LoadedSession>>();
	private readonly unloading = new Map<
		string,
		{ profileId: string; task: Promise<void> }
	>();
	private shutdown?: Promise<void>;

	constructor(
		private readonly store: Pick<ConfigStore, "resolveProfile" | "getProfile">,
		private readonly activity: ProfileActivity,
		private readonly sessionFactory: typeof createSession = createSession,
		private readonly imageGenerator: typeof generateProfileImage = generateProfileImage,
	) {}

	subscribe(listener: (event: SessionEvent) => void) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit(event: SessionEvent) {
		for (const listener of this.listeners) listener(event);
	}

	private register(key: string, profileId: string, session: PiSession) {
		const entry = { session, busy: false, profileId };
		this.sessions.set(key, entry);
		session.subscribe((event) =>
			this.emit({
				type: "session_event",
				profileId,
				sessionId: session.sessionId,
				event,
			}),
		);
		return entry;
	}

	private unload(key: string, entry: LoadedSession) {
		const existing = this.unloading.get(key);
		if (existing) return existing.task;
		if (this.sessions.get(key) !== entry) return Promise.resolve();
		clearTimeout(entry.idleTimer);
		this.sessions.delete(key);
		const task = Promise.resolve()
			.then(async () => {
				try {
					if (entry.busy && entry.turn) {
						const turn = entry.turn;
						await entry.session.abort();
						await turn;
					}
				} finally {
					await disposeSession(entry.session);
				}
			})
			.finally(() => {
				this.unloading.delete(key);
			});
		this.unloading.set(key, { profileId: entry.profileId, task });
		return task;
	}

	private drain(profileId?: string) {
		const tasks = new Set<Promise<void>>();
		for (const closing of this.unloading.values()) {
			if (!profileId || closing.profileId === profileId)
				tasks.add(closing.task);
		}
		for (const [key, entry] of this.sessions) {
			if (!profileId || entry.profileId === profileId)
				tasks.add(this.unload(key, entry));
		}
		return tasks;
	}

	private requireOpen() {
		if (this.shutdown) throw new Error("SERVER_SHUTDOWN");
	}

	close(): Promise<void> {
		this.shutdown ??= Promise.resolve().then(async () => {
			try {
				const images = [...this.imageTasks.values()];
				for (const { controller } of images) controller.abort();
				const initial = this.drain();
				const closing = cleanupErrors(initial);
				// Runtimes already starting may register after the first drain.
				await Promise.allSettled([
					...this.loading,
					...images.map(({ task }) => task),
				]);
				const late = cleanupErrors(
					[...this.drain()].filter((task) => !initial.has(task)),
				);
				checkCleanup([...(await closing), ...(await late)]);
			} finally {
				this.listeners.clear();
			}
		});
		return this.shutdown;
	}

	private scheduleEviction(key: string, entry: LoadedSession) {
		clearTimeout(entry.idleTimer);
		if (entry.busy || this.shutdown || this.sessions.get(key) !== entry) return;
		entry.idleTimer = setTimeout(() => {
			if (entry.busy || this.sessions.get(key) !== entry) return;
			const { profileId, session } = entry;
			if (
				this.activity.isDeleting(profileId) ||
				this.deletingSessions.has(key)
			) {
				this.scheduleEviction(key, entry);
				return;
			}
			void this.unload(key, entry)
				.catch(() => {
					this.emit({
						type: "session_error",
						profileId,
						sessionId: session.sessionId,
						event: "Session shutdown failed",
					});
				})
				.finally(() => {
					// Unused sessions may not have a file and are no longer discoverable.
					if (!session.sessionFile || !existsSync(session.sessionFile)) {
						this.emit({
							type: "session_deleted",
							profileId,
							sessionId: session.sessionId,
						});
					}
				})
				.catch(() => {});
		}, SESSION_IDLE_MS);
		entry.idleTimer.unref();
	}

	/** Called under the profile deletion guard, after new activity has been blocked. */
	async closeProfileSessions(id: string) {
		checkCleanup(await cleanupErrors(this.drain(id)));
	}

	publishProfileDeleted(id: string) {
		this.emit({ type: "profile_deleted", profileId: id });
	}

	private async load(profileId: string, options?: { sessionId: string }) {
		if (this.sessions.size >= 100) throw new Error("SESSION_LIMIT");
		const task = (async () => {
			const profile = await this.store.resolveProfile(profileId);
			this.requireOpen();
			const session = await this.sessionFactory(profile, options);
			return this.register(
				`${profileId}:${options?.sessionId ?? session.sessionId}`,
				profileId,
				session,
			);
		})();
		this.loading.add(task);
		try {
			return await task;
		} finally {
			this.loading.delete(task);
		}
	}

	async createSession(profileId: string) {
		this.requireOpen();
		const release = this.activity.beginSession(profileId);
		try {
			const entry = await this.load(profileId);
			this.requireOpen();
			const sessionId = entry.session.sessionId;
			this.scheduleEviction(`${profileId}:${sessionId}`, entry);
			this.emit({ type: "session_created", profileId, sessionId });
			return { profileId, sessionId };
		} finally {
			release();
		}
	}

	async generateImage(
		profileId: string,
		text: string,
		images: TurnImage[] = [],
	) {
		this.requireOpen();
		const release = this.activity.beginSession(profileId);
		try {
			const profile = await this.store.resolveProfile(profileId);
			this.requireOpen();
			const record = await createImageSession(profile, text, images);
			this.requireOpen();
			const { sessionId } = record;
			const key = `${profileId}:${sessionId}`;
			const controller = new AbortController();
			const signal = AbortSignal.any([
				controller.signal,
				AbortSignal.timeout(120_000),
			]);
			const task = Promise.resolve().then(async () => {
				let status = "failed";
				try {
					const result = await this.imageGenerator(
						profile,
						text,
						images,
						signal,
					);
					if (Buffer.byteLength(result.image.data, "base64") > 10 * 1024 * 1024)
						throw new Error("IMAGE_OUTPUT_TOO_LARGE");
					const message = record.saveResult(result.image, result.model);
					status = "completed";
					this.emit({
						type: "session_event",
						profileId,
						sessionId,
						event: { type: "message_end", message },
					});
					return { sessionId, ...result };
				} catch (error) {
					const message = record.saveResult("Image generation failed.");
					this.emit({
						type: "session_event",
						profileId,
						sessionId,
						event: { type: "message_end", message },
					});
					throw error;
				} finally {
					this.imageTasks.delete(key);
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
						event: { status },
					});
				}
			});
			this.imageTasks.set(key, { controller, task, snapshot: record.snapshot });
			this.emit({ type: "session_created", profileId, sessionId, busy: true });
			return await task;
		} finally {
			release();
		}
	}

	async listSessions(profileId: string) {
		const profile = await this.store.resolveProfile(profileId, {
			ensureWorkspace: false,
		});
		const persisted = await listSessions(profile);
		const result = new Map(
			persisted.map((item) => [
				item.id,
				{
					profileId,
					sessionId: item.id,
					name: item.name,
					busy: this.imageTasks.has(`${profileId}:${item.id}`),
				},
			]),
		);
		for (const entry of this.sessions.values()) {
			if (entry.profileId !== profileId) continue;
			const sessionId = entry.session.sessionId;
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
		this.requireOpen();
		const key = `${profileId}:${sessionId}`;
		if (this.deletingSessions.has(key)) throw new Error("SESSION_BUSY");
		const release = this.activity.beginSession(profileId);
		try {
			const closing = this.unloading.get(key);
			if (closing) await closing.task;
			this.requireOpen();
			if (this.deletingSessions.has(key)) throw new Error("SESSION_BUSY");
			let entry = this.sessions.get(key);
			if (!entry) {
				if (this.openingSessions.has(key)) throw new Error("SESSION_BUSY");
				this.openingSessions.add(key);
				try {
					const profile = await this.store.resolveProfile(profileId);
					const active = this.imageTasks.get(key);
					const saved = active
						? undefined
						: await readImageSession(profile, sessionId);
					this.requireOpen();
					const history =
						active?.snapshot ??
						this.imageTasks.get(key)?.snapshot ??
						(saved && (() => saved));
					if (history) {
						return () => ({
							profileId,
							sessionId,
							busy: this.imageTasks.has(key),
							...history(),
						});
					}
					entry = await this.load(profileId, { sessionId });
				} finally {
					this.openingSessions.delete(key);
				}
			}
			this.requireOpen();
			this.scheduleEviction(key, entry);
		} finally {
			release();
		}
	}

	sessionSnapshot(profileId: string, sessionId: string) {
		const entry = this.sessions.get(`${profileId}:${sessionId}`);
		if (!entry) throw new Error("SESSION_LOST");
		return {
			profileId,
			sessionId,
			busy: entry.busy,
			imageInput: entry.session.model?.input.includes("image") ?? false,
			messages: entry.session.sessionManager
				.getBranch()
				.flatMap((item) => (item.type === "message" ? [item.message] : [])),
		};
	}

	async getSessionImage(profileId: string, sessionId: string, imageId: string) {
		if (
			this.deletingSessions.has(`${profileId}:${sessionId}`) ||
			imageId === "latest"
		)
			return;
		const profile = await this.store.resolveProfile(profileId, {
			ensureWorkspace: false,
		});
		return readSessionImage(
			sessionFilesDir(profile.profileDir, sessionId),
			imageId,
		);
	}

	private async generateChatImage(
		profileId: string,
		sessionId: string,
		targetId: string,
		prompt: string,
		reference?: string,
		turnSignal?: AbortSignal,
	) {
		if (targetId === profileId) throw new Error("IMAGE_MODEL_UNAVAILABLE");
		const release = this.activity.beginSession(targetId);
		try {
			const target = await this.store.resolveProfile(targetId, {
				ensureWorkspace: false,
			});
			const source = await this.store.resolveProfile(profileId, {
				ensureWorkspace: false,
			});
			const dir = sessionFilesDir(source.profileDir, sessionId);
			const images: TurnImage[] = [];
			if (reference !== undefined) {
				const image = await readSessionImage(dir, reference);
				if (!image) throw new Error("IMAGE_REFERENCE_NOT_FOUND");
				images.push({
					type: "image",
					mimeType: image.mimeType,
					data: image.bytes.toString("base64"),
				});
			}
			const deadline = AbortSignal.timeout(120_000);
			const signal = turnSignal
				? AbortSignal.any([turnSignal, deadline])
				: deadline;
			signal.throwIfAborted();
			const result = await this.imageGenerator(target, prompt, images, signal);
			signal.throwIfAborted();
			return {
				imageId: await saveSessionImage(dir, result.image),
				model: result.model,
			};
		} finally {
			release();
		}
	}

	async startTurn(
		profileId: string,
		sessionId: string,
		text: string,
		{
			tools,
			images,
			systemPrompt,
		}: { tools?: TurnTools; images?: TurnImage[]; systemPrompt?: string } = {},
	) {
		if (!text.trim()) throw new Error("INVALID_INPUT");
		const { imageGenerationProfileId } = await this.store.getProfile(profileId);
		if (await this.openSession(profileId, sessionId))
			throw new Error("SESSION_READ_ONLY");
		this.requireOpen();
		const key = `${profileId}:${sessionId}`;
		const entry = this.sessions.get(key);
		if (!entry) throw new Error("SESSION_LOST");
		if (entry.busy || this.deletingSessions.has(key))
			throw new Error("SESSION_BUSY");
		if (images?.length && !entry.session.model?.input.includes("image"))
			throw new Error("IMAGE_INPUT_UNSUPPORTED");
		const release = this.activity.beginSession(profileId);
		const turnTools = imageGenerationProfileId
			? withChatImageTool(
					(prompt, reference, signal) =>
						this.generateChatImage(
							profileId,
							sessionId,
							imageGenerationProfileId,
							prompt,
							reference,
							signal,
						),
					tools,
				)
			: tools;
		entry.busy = true;
		clearTimeout(entry.idleTimer);
		const turn = (async () => {
			let outcome: {
				status: "completed" | "failed" | "aborted";
				error?: string;
			} = { status: "completed" };
			let uninstall: (() => void) | undefined;
			try {
				if (turnTools || systemPrompt !== undefined)
					uninstall = installTurnOptions(entry.session, {
						tools: turnTools,
						systemPrompt,
					});
				this.emit({
					type: "session_updated",
					profileId,
					sessionId,
					busy: true,
				});
				await entry.session.prompt(
					text,
					images?.length ? { images } : undefined,
				);
				const last = entry.session.messages.at(-1);
				if (last?.role === "assistant" && last.stopReason === "aborted")
					outcome = { status: "aborted" };
				else if (last?.role === "assistant" && last.stopReason === "error")
					outcome = { status: "failed", error: last.errorMessage };
			} catch (error) {
				outcome = { status: "failed", error: String(error) };
			} finally {
				turnTools?.close();
				try {
					uninstall?.();
				} catch {
					outcome = { status: "failed", error: "Could not clear turn options" };
				}
				entry.busy = false;
				this.scheduleEviction(key, entry);
				release();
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
		entry.turn = turn;
		const clear = () => {
			if (entry.turn === turn) entry.turn = undefined;
		};
		void turn.then(clear, clear);
	}

	async abortSession(profileId: string, sessionId: string) {
		const key = `${profileId}:${sessionId}`;
		if (this.deletingSessions.has(key) || this.activity.isDeleting(profileId))
			throw new Error("SESSION_BUSY");
		const entry = this.sessions.get(key);
		if (!entry) throw new Error("SESSION_LOST");
		await entry.session.abort();
	}

	async deleteSession(profileId: string, sessionId: string) {
		this.requireOpen();
		const key = `${profileId}:${sessionId}`;
		if (this.openingSessions.has(key) || this.deletingSessions.has(key))
			throw new Error("SESSION_BUSY");
		const release = this.activity.beginSession(profileId);
		this.deletingSessions.add(key);
		try {
			const entry = this.sessions.get(key);
			if (entry?.busy || this.imageTasks.has(key))
				throw new Error("SESSION_BUSY");
			const profile = await this.store.resolveProfile(profileId);
			const files = sessionFilesDir(profile.profileDir, sessionId);
			const path = await findSessionPath(profile, sessionId);
			const closing = this.unloading.get(key);
			if (closing) await closing.task;
			if (!entry && !path) throw new Error("SESSION_LOST");
			if (entry) await this.unload(key, entry);
			await rm(files, { recursive: true, force: true });
			if (path) await unlink(path);
			this.emit({ type: "session_deleted", profileId, sessionId });
		} finally {
			this.deletingSessions.delete(key);
			release();
		}
	}
}
