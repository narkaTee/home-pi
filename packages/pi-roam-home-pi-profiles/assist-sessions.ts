import {
	type Context,
	type Ctx,
	NAME_MAX,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { AssistWorkspace } from "./contract.ts";
import { profilesPlugin } from "./plugin.ts";

const by = { kind: "plugin", plugin: profilesPlugin.name } as const;
const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function sessionName(text: string): string {
	let name = "";
	let count = 0;
	for (const { segment } of segments.segment(
		text.replace(/\s+/gu, " ").trim(),
	)) {
		if (count++ === 20 || name.length + segment.length > NAME_MAX) break;
		name += segment;
	}
	return name.trimEnd() || "Home Pi Assist";
}

/** Find the group's native workspace by kind, so it survives restarts and renames. */
export async function findOrCreateAssistWorkspace(
	workspace: WorkspaceId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<WorkspaceId> {
	const parent = withTicks(await ctx.get(Workspace, { workspace }), "present");
	if (!parent) throw new Error("Assist workspace parent unavailable");
	const children = await until(parent.children, () => true, ctx);
	const existing = children.rows.find(
		({ kind }) => kind === AssistWorkspace.name,
	);
	if (existing) return existing.workspace;

	const created = await makeWorkspace(
		await ctx.get(Things, {}),
		AssistWorkspace,
		{
			workspace,
			name: "Home Pi",
			input: {},
			by,
		},
		ctx,
	);
	await until(
		parent.children,
		({ rows }) => rows.some(({ workspace }) => workspace === created.workspace),
		ctx,
	);
	return created.workspace;
}

export function assistSessionCreator(
	openWorkspace: (workspace: WorkspaceId) => Promise<WorkspaceId>,
) {
	const opening = new Map<WorkspaceId, Promise<WorkspaceId>>();
	function workspaceFor(parent: WorkspaceId): Promise<WorkspaceId> {
		const existing = opening.get(parent);
		if (existing) return existing;
		// Only group setup is shared. Each turn creates its own session independently.
		const pending = openWorkspace(parent).finally(() => opening.delete(parent));
		opening.set(parent, pending);
		return pending;
	}

	return async (
		parent: WorkspaceId,
		model: ModelChoice,
		firstMessage: string,
		things: Reference<typeof Things>,
		ctx: Context,
	): Promise<SessionId> => {
		const workspace = await workspaceFor(parent);
		ctx.abortSignal?.throwIfAborted();
		const created = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace,
				name: sessionName(firstMessage),
				input: { model, shared: false, location: null },
				by,
			},
			ctx,
		);
		return created.workspace as SessionId;
	};
}
