import {
	allow,
	BACKGROUND_CONTEXT,
	checkValue,
	constant,
	defineFacet,
	deny,
	int,
	invalid,
	isChordError,
	method,
	obj,
	SessionId,
	str,
	ThingId,
	until,
	WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	Http,
	type HttpRoute,
	ServerRuntime,
	Things,
	thingServer,
	workspaceServer,
} from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	assistSessionCreator,
	findOrCreateAssistWorkspace,
} from "./assist-sessions.ts";
import {
	type AssistBridge,
	assistSocket,
	MAX_ASSIST_FRAME_BYTES,
} from "./assist-socket.ts";
import {
	AssistWorkspace,
	ConversationAnswer,
	ConversationInput,
	Profile,
	ProfileValue,
} from "./contract.ts";
import { converse } from "./converse.ts";
import { messages } from "./messages.ts";
import { profilesPlugin } from "./plugin.ts";
import { sessionAssist } from "./session-assist.ts";
import { AssistDispatch } from "./session-contract.ts";

const Settings = profilesPlugin.thingValue(Profile, "settings", {
	version: 1,
	schema: ProfileValue,
	empty: { revision: 0, settings: null },
});

const PROFILE_PATH = "/x/home-pi/profiles/:workspace/:thing";
const hidden = { kind: "error", status: 404 } as const;

function profileTarget({
	workspace,
	thing,
}: Record<string, string>):
	| { workspace: WorkspaceId; thing: ThingId }
	| undefined {
	if (
		!workspace ||
		!thing ||
		checkValue(WorkspaceId, workspace) ||
		checkValue(ThingId, thing)
	)
		return;
	return { workspace: workspace as WorkspaceId, thing: thing as ThingId };
}

const describeProfile: HttpRoute = async (request, ctx) => {
	const target = profileTarget(request.params);
	if (!target) return hidden;
	try {
		const ref = await ctx.get(Profile.contract, target);
		const connect = withTicks(ref, "connect");
		if (!connect) return hidden;
		const { kind } = await connect.describe({}, ctx);
		const name = await until(ref.name, () => true, ctx);
		return {
			kind: "json",
			value: { name, kind },
			headers: { "Cache-Control": "no-store" },
		};
	} catch (error) {
		if (
			isChordError(error) &&
			(error.code === "forbidden" || error.code === "invalid")
		)
			return hidden;
		throw error;
	}
};

type AssistConversationKey = { pairing: string; conversationId: string };

// Only the server resolves HA IDs to sessions. The socket never accepts a Roam session ID.
const AssistConversations = profilesPlugin.table("assist-conversations", {
	version: 1,
	columns: { pairing: str(), conversationId: str(), session: SessionId },
	key: ["pairing", "conversationId"],
});

const RunAssist = profilesPlugin.local("assist-run", {
	version: 2,
	params: {},
	members: {
		run: method(
			obj({
				workspace: WorkspaceId,
				thing: ThingId,
				input: ConversationInput,
				id: int(),
			}),
			ConversationAnswer,
		),
	},
});

export default defineFacet((host, self) => {
	workspaceServer(host, AssistWorkspace, {});
	let nextRun = 0;
	const bridges = new Map<
		number,
		{ conversationKey?: AssistConversationKey; assist: AssistBridge }
	>();
	const leases = sessionAssist();
	const activeConversations = new Set<string>();
	const emptySignal = new AbortController().signal;
	host.serve(
		AssistDispatch,
		({ session }) => ({
			call: async ({ request, ...input }, ctx) => {
				const result = await leases.call(
					session,
					request,
					input,
					ctx.abortSignal ?? emptySignal,
				);
				return result.kind === "result"
					? {
							kind: "result",
							text: JSON.stringify(result.data),
							error: result.error,
						}
					: result;
			},
		}),
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("matching worker only"),
				),
		},
	);
	host.serve(RunAssist, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const conversations = self.table(AssistConversations);
		// Shared setup must not be cancelled by one of the waiting turns.
		const createSession = assistSessionCreator((parent) =>
			runtime.value.host.root(
				(root) => findOrCreateAssistWorkspace(parent, root),
				withAbortSignal(AbortSignal.timeout(30_000), BACKGROUND_CONTEXT),
			),
		);
		return {
			run: ({ workspace, thing, input, id }, ctx) =>
				runtime.value.host.root(async (root) => {
					const turn = bridges.get(id);
					if (!turn) return { kind: "provider_failed" } as const;
					const read = withTicks(
						await root.get(Profile.contract, { workspace, thing }),
						"read",
					);
					if (!read) return { kind: "not_configured" } as const;
					const { settings } = await until(read.profile, () => true, root);
					const key = turn.conversationKey;
					const existing = key
						? await self.tx((tx) => tx.get(conversations, key), ctx)
						: undefined;
					return converse(
						workspace,
						thing,
						settings,
						input,
						root,
						turn.assist,
						leases,
						{
							existing: existing?.session,
							create: async (model, firstMessage, bounded) => {
								const session = await createSession(
									workspace,
									model,
									firstMessage,
									await root.get(Things, {}),
									bounded,
								);
								if (key)
									await self.tx(
										(tx) => tx.put(conversations, { ...key, session }),
										bounded,
									);
								return session;
							},
						},
					);
				}, ctx),
		};
	});
	self.contribute(Http, {
		maxPayload: MAX_ASSIST_FRAME_BYTES,
		sockets: {
			[`${PROFILE_PATH}/conversation/ws`]: (socket, request, ctx) => {
				const target = profileTarget(request.params);
				const token = /^Bearer ([^\s]+)$/i.exec(
					request.headers.get("authorization") ?? "",
				)?.[1];
				const principal = ctx.principal;
				if (
					!target ||
					!token ||
					principal?.kind !== "person" ||
					!principal.signIn
				) {
					socket.close(1008, "Profile unavailable");
					return;
				}
				const lifetime = AbortSignal.any([
					AbortSignal.timeout(85_000),
					...(ctx.abortSignal ? [ctx.abortSignal] : []),
				]);
				const checkAccess = async () => {
					const current = await (await ctx.get(SignIns, {})).verify(token, ctx);
					if (
						current?.kind !== "person" ||
						current.person !== principal.person ||
						current.signIn !== principal.signIn
					) {
						throw invalid("args", "Profile unavailable");
					}
					const ref = await ctx.get(Profile.contract, target);
					const connect = withTicks(ref, "connect");
					if (!connect) throw invalid("args", "Profile unavailable");
					return connect.describe({}, ctx);
				};
				return assistSocket(socket, lifetime, async (input, bridge) => {
					if ((await checkAccess()).kind !== "conversation")
						return { kind: "not_configured" };
					const pairing = `${target.workspace}/${target.thing}/${principal.signIn}`;
					const conversationKey = input.conversationId
						? { pairing, conversationId: input.conversationId }
						: undefined;
					// Turns without a conversation ID always create their own session.
					const lock = conversationKey && JSON.stringify(conversationKey);
					if (bridge.signal.aborted || (lock && activeConversations.has(lock)))
						return { kind: "provider_failed" };
					if (lock) activeConversations.add(lock);
					const id = ++nextRun;
					// An admitted turn keeps access to its offered tools until it ends.
					bridges.set(id, { conversationKey, assist: bridge });
					try {
						return await (await ctx.get(RunAssist, {})).run(
							{ ...target, id, input },
							ctx,
						);
					} finally {
						bridges.delete(id);
						if (lock) activeConversations.delete(lock);
					}
				});
			},
		},
		routes: {
			[`GET ${PROFILE_PATH}`]: describeProfile,
		},
	});
	thingServer(host, Profile, {
		values: [Settings],
		implement: ({ thing, workspace, self }) => {
			const profile = Settings.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			return {
				profile: () => profile.value,
				describe: async (_args, ctx) => ({
					kind:
						(await until(profile.value, () => true, ctx)).settings?.kind ??
						null,
				}),
				imageModels: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const offered = await root.get(SessionModels, {
							workspace,
							agents: "new",
						});
						await until(offered.complete, Boolean, root);
						const catalog = withTicks(offered, "worker");
						if (!catalog)
							throw invalid("args", "The model catalog is not available.");
						return catalog.typed({ type: "image" }, root);
					}, ctx),
				save: async ({ revision, settings }, ctx) => {
					await runtime.value.host.root(async (root) => {
						const offered = await root.get(SessionModels, {
							workspace,
							agents: "new",
						});
						await until(offered.complete, Boolean, root);
						const catalog = withTicks(offered, "worker");
						if (!catalog)
							throw invalid("args", "The model catalog is not available.");
						const rows =
							settings.kind === "image"
								? await catalog.typed({ type: "image" }, root)
								: await catalog.list({}, root);
						if (
							!rows.some(
								(row) =>
									row.provider === settings.model.provider &&
									row.models.some(
										(model) => model.model === settings.model.model,
									),
							)
						) {
							throw invalid(
								"args",
								"That model is not offered in this workspace.",
								{
									message: messages.message("modelUnavailable"),
								},
							);
						}
					}, ctx);
					return profile.update((current) => {
						if (current.revision !== revision) {
							throw invalid(
								"args",
								"The profile changed since the edit began.",
								{
									message: messages.message("profileChanged"),
								},
							);
						}
						if (current.settings && current.settings.kind !== settings.kind) {
							throw invalid(
								"args",
								"The type of a saved profile cannot change.",
							);
						}
						return { revision: revision + 1, settings };
					}, ctx);
				},
			};
		},
	});
});
