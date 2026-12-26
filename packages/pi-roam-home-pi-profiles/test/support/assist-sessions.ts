import assert from "node:assert/strict";
import {
	type SessionId,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	AgentConversation,
	ROOT_MAIN,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { AssistWorkspace } from "../../contract.ts";
import type { RoamFixture } from "./roam-fixture.ts";

export async function assistGroup(env: RoamFixture) {
	const parent = withTicks(env.place, "present");
	assert.ok(parent, "fixture owner can read workspace children");
	const { rows } = await until(
		parent.children,
		({ rows }) => rows.some(({ kind }) => kind === AssistWorkspace.name),
		within("Home Pi workspace", env.context),
	);
	const groups = rows.filter(({ kind }) => kind === AssistWorkspace.name);
	assert.equal(groups.length, 1, "the parent has one Home Pi workspace");
	assert.equal(
		rows.some(({ kind }) => kind === SessionWorkspace.name),
		false,
	);
	const [group] = groups;
	assert.ok(group);
	return group;
}

export async function assistSessions(env: RoamFixture, minimum: number) {
	const group = await assistGroup(env);
	const parent = withTicks(
		await env.client.get(
			Workspace,
			{ workspace: group.workspace },
			env.context,
		),
		"present",
	);
	assert.ok(parent, "fixture owner can expand the Home Pi workspace");
	const { rows } = await until(
		parent.children,
		({ rows }) =>
			rows.filter(({ kind }) => kind === SessionWorkspace.name).length >=
			minimum,
		within("Assist sessions under Home Pi", env.context),
	);
	return rows.filter(({ kind }) => kind === SessionWorkspace.name);
}

export async function transcript(
	env: RoamFixture,
	session: SessionId,
	finalReply: string,
) {
	const read = withTicks(
		await env.client.get(
			AgentConversation,
			{
				session,
				conversation: ROOT_MAIN,
			},
			env.context,
		),
		"read",
	);
	assert.ok(read, "fixture owner can read the Assist transcript");
	// Roam exposes the conversation view as opaque JSON.
	const entriesOf = (view: unknown) =>
		(view as { entries?: readonly EntryRecord[] } | null)?.entries ?? [];
	const view = await until(
		read.view,
		(view) =>
			entriesOf(view).some(({ model }) =>
				model?.some(
					(message) =>
						message.role === "assistant" &&
						message.stopReason === "stop" &&
						message.content.some(
							(part) => part.type === "text" && part.text === finalReply,
						),
				),
			),
		within("completed Assist transcript", env.context),
	);
	return entriesOf(view);
}
