import assert from "node:assert/strict";
import { type SessionId, until, withTicks } from "@earendil-works/pi-roam/v1";
import {
	AgentConversation,
	ROOT_MAIN,
} from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import type { RoamFixture } from "./roam-fixture.ts";

export async function assistSessions(env: RoamFixture, minimum: number) {
	const parent = withTicks(env.place, "present");
	assert.ok(parent, "fixture owner can read workspace children");
	const assists = <T extends { name: string }>(rows: readonly T[]) =>
		rows.filter(({ name }) => name === "Home Pi Assist");
	const { rows } = await until(
		parent.children,
		({ rows }) => assists(rows).length >= minimum,
		within("Assist session children", env.context),
	);
	return assists(rows);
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
