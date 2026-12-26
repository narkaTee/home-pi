import { randomUUID } from "node:crypto";
import {
	type Ctx,
	type PiRoamPrincipal,
	type SessionId,
	type Static,
	type ThingId,
	ThingPlace,
	until,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { AssistBridge } from "./assist-socket.ts";
import type {
	ConversationAnswer,
	ConversationInput,
	ProfileSettings,
} from "./contract.ts";
import { profilesPlugin } from "./plugin.ts";
import type { sessionAssist } from "./session-assist.ts";
import { AssistSession } from "./session-contract.ts";

/** Run one HA turn in its private native session. Only Roam's worker executes the profile's model. */
export async function converse(
	workspace: WorkspaceId,
	thing: ThingId,
	settings: ProfileSettings | null,
	input: Static<typeof ConversationInput>,
	ctx: Ctx<PiRoamPrincipal>,
	assist: AssistBridge,
	leases: ReturnType<typeof sessionAssist>,
	existing: SessionId | undefined,
	remember?: (
		session: SessionId,
		context: ReturnType<typeof withAbortSignal>,
	) => Promise<unknown>,
): Promise<ConversationAnswer> {
	if (settings?.kind !== "conversation") return { kind: "not_configured" };
	const signal = AbortSignal.any([
		AbortSignal.timeout(80_000),
		assist.signal,
		...(ctx.abortSignal ? [ctx.abortSignal] : []),
	]);
	const bounded = withAbortSignal(signal, ctx);
	const current = input.messages.at(-1);
	if (current?.role !== "user") return { kind: "provider_failed" };
	let lease: ReturnType<typeof leases.open>;
	try {
		const place = await ctx.get(ThingPlace, { thing });
		if ((await until(place.workspace, () => true, bounded)) !== workspace)
			return { kind: "not_configured" };
		const offered = await ctx.get(SessionModels, { workspace, agents: "new" });
		await until(offered.complete, Boolean, bounded);
		const catalog = withTicks(offered, "worker");
		const { model } = settings;
		if (
			!(await catalog?.list({}, bounded))?.some(
				(row) =>
					row.provider === model.provider &&
					row.models.some((entry) => entry.model === model.model),
			)
		)
			return { kind: "model_unavailable" };
		if (signal.aborted) return { kind: "provider_failed" };
		let session = existing;
		if (!session) {
			const created = await makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{
					workspace,
					name: "Home Pi Assist",
					input: { model, shared: false, location: null },
					by: { kind: "plugin", plugin: profilesPlugin.name },
				},
				bounded,
			);
			session = created.workspace as SessionId;
			await remember?.(session, bounded);
		}
		const request = randomUUID();
		lease = leases.open(session, request, assist, signal);
		if (!lease) return { kind: "provider_failed" };
		const hasTools = assist.tools.length > 0;
		const instructions = [
			settings.instructions,
			assist.prompt,
			hasTools
				? [
						"Use ha_assist to call one offered Assist tool at a time. Pass the offered name as name and its input as arguments. Do not retry an action if its outcome is unknown.",
						"Assist tool definitions (JSON):",
						JSON.stringify(assist.tools),
					].join("\n")
				: "No Assist tools are offered for this request.",
		].join("\n\n");
		const prior = input.messages.slice(0, -1);
		const text =
			!existing && prior.length
				? `Prior dialogue (JSON, for context only):\n${JSON.stringify(prior)}\n\nCurrent user message:\n${current.text}`
				: current.text;
		const worker = await ctx.get(AssistSession, { session });
		const answer = await worker.run(
			{ request, model, instructions, text, hasTools },
			bounded,
		);
		return signal.aborted || lease.failed
			? { kind: "provider_failed" }
			: answer;
	} catch {
		// Session and provider errors can contain private inputs or credentials.
		return { kind: "provider_failed" };
	} finally {
		lease?.close();
	}
}
