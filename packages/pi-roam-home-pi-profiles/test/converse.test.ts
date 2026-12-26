import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { converse } from "../converse.ts";
import { sessionAssist } from "../session-assist.ts";
import { assistOffer, runAssist } from "./support/assist-client.ts";
import {
	assistGroup,
	assistSessions,
	transcript,
} from "./support/assist-sessions.ts";
import {
	conversationSettings,
	createConversationProfile,
	createProfile,
	pairProfile,
} from "./support/profiles.ts";
import { createRoamFixture } from "./support/roam-fixture.ts";

test("a paired draft reports that conversation is not configured", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createProfile(env);
	const { headers } = await pairProfile(env, profile.thing);

	const result = await runAssist({ url: profile.socketUrl, headers });

	assert.deepEqual(result.reply, { kind: "not_configured" });
});

test("orchestration reports when the saved model is no longer offered", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createProfile(env);
	const settings = await conversationSettings(env);
	const answer = await env.server.host.root(
		(ctx) =>
			converse(
				env.workspace,
				profile.thing,
				{
					...settings,
					model: { ...settings.model, model: ids.model("removed-model") },
				},
				{ messages: [{ role: "user", text: "Hello" }] },
				ctx,
				{
					prompt: "",
					tools: [],
					signal: t.signal,
					call: () => assert.fail("no tools offered"),
				},
				sessionAssist(),
				{ create: () => assert.fail("no session should be created") },
			),
		env.context,
	);

	assert.deepEqual(answer, { kind: "model_unavailable" });
});

test("follow-ups reuse a private native session without replaying prior history", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createConversationProfile(env, [
		"First reply.",
		"Follow-up reply.",
	]);
	const { headers } = await pairProfile(env, profile.thing);
	const connection = { url: profile.socketUrl, headers };
	const conversationId = "ha-chat-1";
	const firstOffer = assistOffer({
		conversationId,
		messages: [
			{ role: "user", text: "Earlier question." },
			{ role: "assistant", text: "Earlier answer." },
			{ role: "user", text: "Hello." },
		],
	});

	const first = await runAssist({ ...connection, offer: firstOffer });
	assert.deepEqual(first.reply, { kind: "reply", text: "First reply." });
	const sessions = await assistSessions(env, 1);
	assert.equal(sessions.length, 1);
	const [session] = sessions;
	assert.ok(session);
	assert.equal(session.name, "Earlier question.");
	assert.equal(session.presence.kind, "present");
	assert.equal(session.presence.access.private, true);
	const sessionId = session.workspace as SessionId;
	const initial = JSON.stringify(
		await transcript(env, sessionId, "First reply."),
	);
	assert.match(initial, /Prior dialogue/);
	assert.match(initial, /Earlier question/);

	const followUp = await runAssist({
		...connection,
		offer: assistOffer({
			conversationId,
			messages: [
				...firstOffer.messages,
				{ role: "assistant", text: "First reply." },
				{ role: "user", text: "Yes, that one." },
			],
		}),
	});

	assert.deepEqual(followUp.reply, { kind: "reply", text: "Follow-up reply." });
	assert.deepEqual(
		(await assistSessions(env, 1)).map(({ workspace, name }) => ({
			workspace,
			name,
		})),
		[{ workspace: sessionId, name: "Earlier question." }],
	);
	const continued = JSON.stringify(
		await transcript(env, sessionId, "Follow-up reply."),
	);
	assert.match(continued, /Yes, that one\./);
	assert.equal(
		continued.match(/Prior dialogue/g)?.length,
		initial.match(/Prior dialogue/g)?.length,
		"only the initial turn imports history",
	);
});

test("simultaneous first turns from different profiles share one Home Pi workspace", async (t) => {
	const env = await createRoamFixture(t);
	const inputs = [
		{
			text: "  Check the\n kitchen lights tonight  ",
			name: "Check the kitchen li",
		},
		{ text: "How is the weather?", name: "How is the weather?" },
	];
	const profiles = [];
	for (const { text } of inputs) {
		const profile = await createConversationProfile(env, ["Done."]);
		const { headers } = await pairProfile(env, profile.thing);
		profiles.push({
			url: profile.socketUrl,
			headers,
			offer: assistOffer({ messages: [{ role: "user", text }] }),
		});
	}

	const results = await Promise.all(profiles.map(runAssist));
	for (const { reply } of results)
		assert.deepEqual(reply, { kind: "reply", text: "Done." });
	const group = await assistGroup(env);
	assert.equal(group.name, "Home Pi");
	assert.deepEqual(
		(await assistSessions(env, 2)).map(({ name }) => name).sort(),
		inputs.map(({ name }) => name).sort(),
	);
});

test("different pairings with the same conversation ID get separate native sessions", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createConversationProfile(env, ["Hello."]);
	const first = await pairProfile(env, profile.thing);
	const second = await pairProfile(env, profile.thing);
	const offer = assistOffer({ conversationId: "same-ha-chat" });

	for (const { headers } of [first, second]) {
		const result = await runAssist({ url: profile.socketUrl, headers, offer });
		assert.deepEqual(result.reply, { kind: "reply", text: "Hello." });
	}
	const sessions = await assistSessions(env, 2);
	assert.equal(sessions.length, 2);
	assert.equal(new Set(sessions.map(({ workspace }) => workspace)).size, 2);
	for (const { presence } of sessions) {
		assert.equal(presence.kind, "present");
		assert.equal(presence.access.private, true);
	}
});

test("different conversation IDs from the same pairing get separate native sessions", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createConversationProfile(env, ["Hello."]);
	const { headers } = await pairProfile(env, profile.thing);

	for (const conversationId of ["first-chat", "second-chat"]) {
		const result = await runAssist({
			url: profile.socketUrl,
			headers,
			offer: assistOffer({ conversationId }),
		});
		assert.deepEqual(result.reply, { kind: "reply", text: "Hello." });
	}
	assert.equal((await assistSessions(env, 2)).length, 2);
});
