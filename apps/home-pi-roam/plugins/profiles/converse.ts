import type { Static, ThingId } from "@earendil-works/pi-roam/v1";
import {
	type Api,
	type Ctx,
	type Model,
	type PiRoamPrincipal,
	ThingPlace,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	type ModelProvider,
	SessionModels,
} from "@earendil-works/pi-roam/v1/providers";
import {
	clampThinkingLevel,
	type InterfaceHolder,
	isModelType,
	loadProvider,
	type Message,
	normalizeContext,
} from "@earendil-works/pi-roam/v1/server";
import type { AssistBridge } from "./assist-socket.ts";
import type {
	ConversationAnswer,
	ConversationInput,
	ProfileSettings,
} from "./contract.ts";
import { runAssist } from "./run-assist.ts";

/** Run the profile’s model with the tools offered for this Assist request. */
export async function converse(
	workspace: WorkspaceId,
	thing: ThingId,
	settings: ProfileSettings | null,
	input: Static<typeof ConversationInput>,
	holdProvider: InterfaceHolder<typeof ModelProvider>,
	ctx: Ctx<PiRoamPrincipal>,
	assist: AssistBridge,
): Promise<ConversationAnswer> {
	if (settings?.kind !== "conversation") return { kind: "not_configured" };
	const choice = settings.model;
	const signal = AbortSignal.any([
		AbortSignal.timeout(80_000),
		...(ctx.abortSignal ? [ctx.abortSignal] : []),
	]);
	try {
		const place = await ctx.get(ThingPlace, { thing });
		if ((await until(place.workspace, () => true, ctx)) !== workspace)
			return { kind: "not_configured" };
		const offered = await ctx.get(SessionModels, { workspace, agents: "new" });
		await until(offered.complete, Boolean, ctx);
		const catalog = withTicks(offered, "worker");
		if (!catalog) return { kind: "model_unavailable" };
		const definition = await catalog.definition(
			{ provider: choice.provider, model: choice.model },
			ctx,
		);
		if (
			!definition ||
			typeof definition !== "object" ||
			!isModelType(definition as Model<Api>, "chat")
		)
			return { kind: "model_unavailable" };
		const model = definition as Model<Api>;
		const provider = await loadProvider(model.provider);
		if (!provider) return { kind: "model_unavailable" };
		const ref = await holdProvider({ workspace, thing: choice.provider }, ctx);
		const use = withTicks(ref, "use");
		if (!use) return { kind: "model_unavailable" };
		// The public authorize API refuses an unbound request for a customized provider.
		// Never try to reuse its credentials against a different definition or endpoint.
		const { auth, env } = await use.authorize({}, ctx);
		const { apiKey, headers, baseUrl } = auth;
		const level = clampThinkingLevel(model, choice.thinking);
		const timestamp = Date.now();
		const messages: Message[] = input.messages.map(({ role, text }) =>
			role === "user"
				? { role, content: text, timestamp }
				: {
						role,
						content: [{ type: "text", text }],
						api: model.api,
						provider: model.provider,
						model: model.id,
						stopReason: "stop",
						timestamp,
						usage: {
							input: 0,
							output: 0,
							cacheRead: 0,
							cacheWrite: 0,
							totalTokens: 0,
							cost: {
								input: 0,
								output: 0,
								cacheRead: 0,
								cacheWrite: 0,
								total: 0,
							},
						},
					},
		);
		const systemPrompt = [settings.instructions, assist.prompt].join("\n\n");
		return runAssist({
			messages,
			assist,
			signal,
			step: (messages, signal) =>
				provider
					.streamSimple(
						{ ...model, baseUrl: baseUrl ?? model.baseUrl },
						normalizeContext({
							systemPrompt,
							messages: [...messages],
							tools: assist.tools,
						}),
						{
							apiKey,
							headers,
							env,
							reasoning: level === "off" ? undefined : level,
							signal,
							maxTokens: 1024,
						},
					)
					.result(),
		});
	} catch {
		// Provider setup errors can contain credential values; none leave Roam.
		return { kind: "model_unavailable" };
	}
}
