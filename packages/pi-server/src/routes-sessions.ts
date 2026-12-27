import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";
import type { AccessPolicy, Operation } from "./access-policy.js";
import { InvalidProfileId, ProfileNotFound } from "./config-store/index.js";
import type {
	SessionEvent,
	SessionService,
	TurnImage,
} from "./session-service.js";
import {
	createTurnBridge,
	InvalidRemoteToolOffer,
	parseTurnTools,
} from "./turn-bridge.js";

export type SessionSocketService = Pick<
	SessionService,
	| "subscribe"
	| "listSessions"
	| "openSession"
	| "sessionSnapshot"
	| "createSession"
	| "generateImage"
	| "getSessionImage"
	| "deleteSession"
	| "startTurn"
	| "abortSession"
>;

const operations = {
	watch: "session:list",
	unwatch: "session:list",
	attach: "session:observe",
	detach: "session:observe",
	create: "session:create",
	generate_image: "session:control",
	delete: "session:delete",
	turn: "session:control",
	abort: "session:control",
	tool_result: "session:control",
} as const satisfies Record<string, Operation>;
const identifiers = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const errors = new Set([
	"INVALID_INPUT",
	"IMAGE_INPUT_UNSUPPORTED",
	"IMAGE_MODEL_UNAVAILABLE",
	"CHAT_MODEL_REQUIRED",
	"MODEL_UNAVAILABLE",
	"MODEL_AMBIGUOUS",
	"IMAGE_GENERATION_FAILED",
	"IMAGE_OUTPUT_TOO_LARGE",
	"SESSION_READ_ONLY",
	"FORBIDDEN",
	"PROFILE_BUSY",
	"SESSION_BUSY",
	"SESSION_LOST",
	"SESSION_LIMIT",
	"SERVER_SHUTDOWN",
]);

const maxImageBytes = 10 * 1024 * 1024;
const imageMimeTypes = new Set([
	"image/jpeg",
	"image/png",
	"image/gif",
	"image/webp",
]);

function parseTurnImages(value: unknown): TurnImage[] | undefined {
	if (value === undefined) return;
	if (!Array.isArray(value) || value.length > 8)
		throw new Error("INVALID_INPUT");
	let remaining = maxImageBytes;
	return value.map((image: unknown) => {
		if (!image || typeof image !== "object") throw new Error("INVALID_INPUT");
		const { data, mimeType } = image as Record<string, unknown>;
		if (
			typeof mimeType !== "string" ||
			!imageMimeTypes.has(mimeType) ||
			typeof data !== "string"
		)
			throw new Error("INVALID_INPUT");
		const bytes = Buffer.from(data, "base64");
		remaining -= bytes.length;
		if (!bytes.length || remaining < 0 || bytes.toString("base64") !== data)
			throw new Error("INVALID_INPUT");
		return { type: "image", mimeType, data };
	});
}

export async function registerSessionRoutes(
	app: FastifyInstance,
	service: SessionSocketService,
	access: AccessPolicy,
) {
	// Allow for base64 expansion and the rest of the turn command.
	await app.register(websocket, { options: { maxPayload: 16 * 1024 * 1024 } });
	app.get<{
		Params: { profileId: string; sessionId: string; imageId: string };
	}>(
		"/api/profiles/:profileId/sessions/:sessionId/images/:imageId",
		async (req, reply) => {
			const { profileId, sessionId, imageId } = req.params;
			if (!identifiers.test(profileId) || !identifiers.test(sessionId))
				return reply.code(404).send({ error: "Image not found" });
			if (
				!(await access.authorize(req, "session:observe", {
					profileId,
					sessionId,
				}))
			)
				return reply.code(403).send({ error: "Forbidden" });
			try {
				const image = await service.getSessionImage(
					profileId,
					sessionId,
					imageId,
				);
				if (image) return reply.type(image.mimeType).send(image.bytes);
			} catch (error) {
				if (
					!(
						error instanceof InvalidProfileId ||
						error instanceof ProfileNotFound
					)
				)
					throw error;
			}
			return reply.code(404).send({ error: "Image not found" });
		},
	);
	app.get(
		"/api/sessions/ws",
		{
			websocket: true,
			preValidation: async (req, reply) => {
				if (!(await access.authorizeWebSocket?.(req)))
					return reply.code(403).send({ error: "Forbidden" });
			},
		},
		(socket, req) => {
			const canBridgeTools = access.authorizeTurnTools?.(req) === true;
			let bridge: ReturnType<typeof createTurnBridge> | undefined;
			const watches = new Map<string, SessionEvent[] | null>();
			const attached = new Set<string>();
			const send = (payload: unknown) => {
				if (socket.readyState !== socket.OPEN) return;
				try {
					socket.send(JSON.stringify(payload));
				} catch {
					socket.terminate();
				}
			};
			const unsubscribe = service.subscribe((event) => {
				const { type, profileId, sessionId } = event;
				const watch = watches.get(profileId);
				const attachment = `${profileId}:${sessionId}`;
				const watching =
					watch !== undefined &&
					type !== "session_event" &&
					type !== "turn_finished" &&
					type !== "session_error";
				const observing =
					attached.has(attachment) ||
					(type === "profile_deleted" &&
						[...attached].some((key) => key.startsWith(`${profileId}:`)));
				if (watching && watch) watch.push(event);
				if (observing || (watching && watch === null))
					send({ kind: "event", ...event });
				if (type === "session_deleted") attached.delete(attachment);
				if (type === "profile_deleted") {
					for (const key of attached)
						if (key.startsWith(`${profileId}:`)) attached.delete(key);
				}
			});
			socket.on("close", () => {
				bridge?.close();
				unsubscribe();
			});
			socket.on("error", () => socket.terminate());

			async function handle(raw: string, binary: boolean) {
				let id: string | null = null;
				try {
					if (binary) throw new Error("INVALID_INPUT");
					let command: Record<string, unknown>;
					try {
						command = JSON.parse(raw);
					} catch {
						throw new Error("INVALID_INPUT");
					}
					if (!command || typeof command !== "object" || Array.isArray(command))
						throw new Error("INVALID_INPUT");
					if (
						typeof command.id !== "string" ||
						!command.id ||
						command.id.length > 128
					)
						throw new Error("INVALID_INPUT");
					id = command.id;
					const { op, profileId, sessionId, text, systemPrompt } = command;
					if (
						typeof op !== "string" ||
						!Object.hasOwn(operations, op) ||
						typeof profileId !== "string" ||
						!identifiers.test(profileId)
					)
						throw new Error("INVALID_INPUT");
					const action = op as keyof typeof operations;
					if (systemPrompt !== undefined && action !== "turn")
						throw new Error("INVALID_INPUT");
					const scoped =
						action !== "watch" &&
						action !== "unwatch" &&
						action !== "create" &&
						action !== "generate_image";
					if (
						scoped &&
						(typeof sessionId !== "string" || !identifiers.test(sessionId))
					)
						throw new Error("INVALID_INPUT");
					const session = scoped ? String(sessionId) : undefined;
					if (
						!(await access.authorize(req, operations[action], {
							profileId,
							sessionId: session,
						}))
					)
						throw new Error("FORBIDDEN");
					if (socket.readyState !== socket.OPEN) return;
					const key = `${profileId}:${session}`;
					const ok = (result?: unknown) =>
						send({ kind: "response", id, ok: true, result });
					switch (action) {
						case "watch": {
							const pending: SessionEvent[] = [];
							watches.set(profileId, pending);
							try {
								const snapshot = await service.listSessions(profileId);
								const sessions = new Map(
									snapshot.map((item) => [item.sessionId, item]),
								);
								for (const event of pending) {
									if (event.type === "profile_deleted") sessions.clear();
									if (!event.sessionId) continue;
									if (event.type === "session_deleted")
										sessions.delete(event.sessionId);
									if (
										event.type === "session_created" ||
										event.type === "session_updated"
									)
										sessions.set(event.sessionId, {
											profileId,
											sessionId: event.sessionId,
											name: sessions.get(event.sessionId)?.name,
											busy: event.busy ?? false,
										});
								}
								ok({ profileId, sessions: [...sessions.values()] });
								watches.set(profileId, null);
							} catch (error) {
								watches.delete(profileId);
								throw error;
							}
							return;
						}
						case "unwatch":
							watches.delete(profileId);
							return ok();
						case "create":
							return ok(await service.createSession(profileId));
						case "generate_image":
							if (
								!(await access.authorize(req, "session:create", { profileId }))
							)
								throw new Error("FORBIDDEN");
							if (socket.readyState !== socket.OPEN) return;
							if (
								typeof text !== "string" ||
								!text.trim() ||
								command.assist !== undefined ||
								sessionId !== undefined
							)
								throw new Error("INVALID_INPUT");
							return ok(
								await service.generateImage(
									profileId,
									text,
									parseTurnImages(command.images),
								),
							);
					}
					if (!session) throw new Error("INVALID_INPUT");
					switch (action) {
						case "attach": {
							const image = await service.openSession(profileId, session);
							// No async gap between reading history, sending it, and subscribing.
							ok(image?.() ?? service.sessionSnapshot(profileId, session));
							attached.add(key);
							return;
						}
						case "detach":
							attached.delete(key);
							break;
						case "delete":
							await service.deleteSession(profileId, session);
							break;
						case "turn": {
							if (typeof text !== "string" || !text.trim())
								throw new Error("INVALID_INPUT");
							if (
								(systemPrompt !== undefined || command.assist !== undefined) &&
								!canBridgeTools
							)
								throw new Error("FORBIDDEN");
							if (
								systemPrompt !== undefined &&
								(typeof systemPrompt !== "string" ||
									!systemPrompt.trim() ||
									!attached.has(key))
							)
								throw new Error("INVALID_INPUT");
							if (command.assist === undefined) {
								await service.startTurn(profileId, session, text, {
									images: parseTurnImages(command.images),
									systemPrompt,
								});
								break;
							}
							if (command.images !== undefined || bridge || !attached.has(key))
								throw new Error("INVALID_INPUT");
							bridge = createTurnBridge(
								parseTurnTools(command.assist),
								{ turnId: id, profileId, sessionId: session },
								send,
							);
							try {
								await service.startTurn(profileId, session, text, {
									tools: bridge,
									systemPrompt,
								});
							} catch (error) {
								bridge.close();
								throw error;
							}
							break;
						}
						case "tool_result":
							if (!canBridgeTools) throw new Error("FORBIDDEN");
							if (!bridge?.accept(command)) throw new Error("INVALID_INPUT");
							break;
						case "abort":
							await service.abortSession(profileId, session);
							break;
					}
					ok();
				} catch (error) {
					if (error instanceof InvalidRemoteToolOffer) {
						send({
							kind: "response",
							id,
							ok: false,
							error: "INVALID_INPUT",
							detail: error.message,
						});
						return;
					}
					const message =
						error instanceof InvalidProfileId
							? "INVALID_INPUT"
							: error instanceof Error
								? error.message
								: "";
					const code =
						error instanceof ProfileNotFound ||
						(error as NodeJS.ErrnoException)?.code === "ENOENT"
							? "NOT_FOUND"
							: errors.has(message)
								? message
								: "SESSION_FAILURE";
					send({ kind: "response", id, ok: false, error: code });
				}
			}
			let queue = Promise.resolve();
			socket.on("message", (data, binary) => {
				queue = queue.then(() =>
					socket.readyState === socket.OPEN
						? handle(data.toString(), binary)
						: undefined,
				);
			});
		},
	);
}
