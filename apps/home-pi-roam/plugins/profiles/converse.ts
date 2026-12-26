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
import type {
	ConversationAnswer,
	ConversationInput,
	ProfileSettings,
} from "./contract.ts";

/** Complete a text-only turn. No session is made and no tools or provider options come from the caller. */
export async function converse(
	workspace: WorkspaceId,
	thing: ThingId,
	settings: ProfileSettings | null,
	input: Static<typeof ConversationInput>,
	holdProvider: InterfaceHolder<typeof ModelProvider>,
	ctx: Ctx<PiRoamPrincipal>,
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
		const answer = await provider
			.streamSimple(
				{ ...model, baseUrl: baseUrl ?? model.baseUrl },
				normalizeContext({ systemPrompt: settings.instructions, messages }),
				{
					apiKey,
					headers,
					env,
					reasoning: level === "off" ? undefined : level,
					signal,
					maxTokens: 1024,
				},
			)
			.result();
		if (answer.stopReason !== "stop" && answer.stopReason !== "length")
			return { kind: "provider_failed" };
		const text = answer.content
			.flatMap((part) => (part.type === "text" ? [part.text] : []))
			.join("")
			.trim();
		return text ? { kind: "reply", text } : { kind: "provider_failed" };
	} catch {
		// Provider and transport exceptions can contain credential values; none leave Roam.
		return { kind: "model_unavailable" };
	}
}
