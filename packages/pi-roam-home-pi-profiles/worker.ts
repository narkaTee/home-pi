import {
	allow,
	BACKGROUND_CONTEXT,
	constant,
	contribute,
	defineFacet,
	deny,
	type SessionId,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	chord,
	defineExtension,
	type Extension,
	LiveDoc,
	ROOT_CONVERSATION_ID,
	type ToolExecutionResult,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import {
	defineTool,
	HarnessPlugins,
	SessionHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { profilesPlugin } from "./plugin.ts";
import { AssistDispatch, AssistSession } from "./session-contract.ts";

const failed = { kind: "provider_failed" } as const;
const unavailable = () =>
	({
		output: [
			{
				type: "text",
				text: "Assist tool unavailable. Do not assume the action happened.",
			},
		],
		isError: true,
	}) satisfies ToolExecutionResult;

// The same native session can also receive non-HA inputs. Do not offer the
// bridge to a run that contains any of them, even if it also contains our turn.
async function assistRun(tx: Tx, request: string) {
	const live = await tx.doc(LiveDoc, ROOT_CONVERSATION_ID);
	if (live.run?.inputs.length !== 1) return;
	const submission = await tx.submission(live.run.inputs[0]);
	if (submission?.status === "placed" && submission.requestId === request)
		return live.run.taskId;
}

export default defineFacet((host) => {
	let active:
		| { session: SessionId; request: string; failed: boolean }
		| undefined;
	const tool = defineTool({
		name: "ha_assist",
		description:
			"Call one Home Assistant Assist tool listed in the current instructions.",
		parameters: {
			type: "object",
			properties: {
				name: { type: "string" },
				arguments: { type: "object", additionalProperties: true },
			},
			required: ["name", "arguments"],
			additionalProperties: false,
		},
		direct: true,
		callers: ["model"],
		execute: async ({ name, arguments: args }, api, context) => {
			const turn = active;
			if (
				!turn ||
				turn.failed ||
				api.conversationId !== ROOT_CONVERSATION_ID ||
				typeof name !== "string" ||
				!args ||
				typeof args !== "object" ||
				Array.isArray(args)
			)
				return unavailable();
			try {
				const belongs = await api.commit(async (tx) => {
					const owner = (await tx.task(api.taskId))?.owner;
					return (
						owner !== undefined && owner === (await assistRun(tx, turn.request))
					);
				}, context);
				if (!belongs || active !== turn || turn.failed) return unavailable();
				const result = await chord(async (ctx) => {
					const bridge = await ctx.get(AssistDispatch, {
						session: turn.session,
					});
					return bridge.call(
						{ request: turn.request, id: api.callId, name, args },
						ctx,
					);
				}, context);
				return result.kind === "result"
					? ({
							output: [{ type: "text", text: result.text }],
							isError: result.error,
						} satisfies ToolExecutionResult)
					: unavailable();
			} catch {
				turn.failed = true;
				return unavailable();
			}
		},
	});
	const extension = defineExtension({
		name: profilesPlugin.id("assist-tools"),
		tools: [tool],
	});
	let tools: { set(value: readonly Extension[]): void } | undefined;
	contribute(host, profilesPlugin.id("assist-tools-part"), (self) => {
		const available = self.writable<readonly Extension[]>([]);
		self.contribute(HarnessPlugins, available);
		tools = available;
	});
	host.serve(
		AssistSession,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			return {
				run: async (
					{ request, model, instructions, text, hasTools },
					caller,
				) => {
					if (active || !tools) return failed;
					const turn = { session, request, failed: false };
					active = turn;
					if (hasTools) tools.set([extension]);
					const signal = AbortSignal.any([
						AbortSignal.timeout(80_000),
						...(caller.abortSignal ? [caller.abortSignal] : []),
					]);
					const ctx = withAbortSignal(signal, caller);
					let cancel: (() => Promise<void>) | undefined;
					try {
						const opened = await until(
							harness,
							(value) => value !== undefined,
							ctx,
						);
						if (!opened || opened.closing) return failed;
						await opened.ready(ctx);
						const main = await opened.durable.conversation(
							ROOT_CONVERSATION_ID,
							ctx,
						);
						if (!main || opened.closing) return failed;
						if (
							await main.commit(
								async (tx) => Boolean((await tx.doc(LiveDoc, main.id)).run),
								ctx,
							)
						)
							return failed;
						const exact = { provider: model.provider, modelId: model.model };
						await main.configure(
							{
								model: exact,
								thinkingLevel: model.thinking,
								extensions: hasTools ? [extension] : [],
								tools: hasTools ? [tool] : [],
								instructions,
								maxTurns: 9,
								compaction: { enabled: false },
							},
							ctx,
						);
						const agent = await main.agent(ctx);
						if (
							agent.model?.provider !== exact.provider ||
							agent.model.modelId !== exact.modelId
						)
							return { kind: "model_unavailable" };
						if (
							agent.callable.length ||
							agent.deferred.length ||
							agent.tools.length !== Number(hasTools) ||
							(hasTools && agent.tools[0]?.name !== tool.name)
						)
							return failed;
						if (opened.closing || signal.aborted) return failed;
						cancel = async () => {
							const cleanup = withAbortSignal(
								AbortSignal.timeout(2_000),
								BACKGROUND_CONTEXT,
							);
							const run = await main.commit(
								(tx) => assistRun(tx, request),
								cleanup,
							);
							if (run) await opened.durable.abortTask(run, cleanup);
						};
						const draft = inputDraft(
							{
								kind: "plugin",
								plugin: profilesPlugin.name,
								name: "Home Assistant",
							},
							text,
							[],
						);
						const submission = await main.submit(
							{ ...draft, requestId: request, whenBusy: "reject" },
							ctx,
						);
						const settled = await submission.wait(ctx);
						cancel = undefined;
						if (
							turn.failed ||
							settled?.status !== "done" ||
							settled.type !== "input"
						)
							return failed;
						const { entries } = await main.context(ctx, { at: settled.answer });
						const reply = entries
							.find(({ id }) => id === settled.answer)
							?.model?.find(({ role }) => role === "assistant");
						if (reply?.role !== "assistant" || reply.stopReason !== "stop")
							return failed;
						const answer = reply.content
							.flatMap((part) => (part.type === "text" ? [part.text] : []))
							.join("")
							.trim();
						return answer ? { kind: "reply", text: answer } : failed;
					} catch {
						return failed;
					} finally {
						turn.failed = true;
						tools.set([]);
						await cancel?.().catch(() => undefined);
						active = undefined;
					}
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("server only")),
		},
	);
});
