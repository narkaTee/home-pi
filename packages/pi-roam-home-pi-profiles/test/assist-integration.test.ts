import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { assistOffer, assistTool, runAssist } from "./support/assist-client.ts";
import { assistSessions, transcript } from "./support/assist-sessions.ts";
import { createConversationProfile, pairProfile } from "./support/profiles.ts";
import { createRoamFixture } from "./support/roam-fixture.ts";

const stateTool = assistTool("ha__test_state");
const otherTool = assistTool("ha__another_tool");
const args = { name: "Bed Light" };
const state = { data: { state: "on" }, error: false };

function holdStateToolResult(
	options: Omit<Parameters<typeof runAssist>[0], "onToolCall">,
) {
	const toolRequested = Promise.withResolvers<void>();
	const toolResult = Promise.withResolvers<typeof state>();
	const result = runAssist({
		...options,
		onToolCall: () => {
			toolRequested.resolve();
			return toolResult.promise;
		},
	});
	return {
		result,
		waitForTool: () =>
			Promise.race([
				toolRequested.promise,
				result.then(() => assert.fail("Turn closed before asking for a tool")),
			]),
		release: () => toolResult.resolve(state),
	};
}

test("the worker sees tool results, but only tools offered on the current turn reach Assist", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createConversationProfile(env, [
		callAnswer("ha_assist", { name: otherTool.name, arguments: {} }),
		callAnswer("ha_assist", { name: stateTool.name, arguments: args }),
		"Bed Light is on.",
		callAnswer("ha_assist", { name: stateTool.name, arguments: {} }),
		callAnswer("ha_assist", { name: otherTool.name, arguments: {} }),
		"Follow-up complete.",
	]);
	const { headers } = await pairProfile(env, profile.thing);
	const connection = {
		url: profile.socketUrl,
		headers,
		onToolCall: () => state,
	};
	const conversationId = "ha-chat-1";

	const first = await runAssist({
		...connection,
		offer: assistOffer({ conversationId, tools: [stateTool] }),
	});
	assert.deepEqual(first, {
		reply: { kind: "reply", text: "Bed Light is on." },
		code: 1005,
		toolCalls: [
			{ kind: "tool_call", callId: "1", name: stateTool.name, arguments: args },
		],
	});
	const [session] = await assistSessions(env, 1);
	assert.ok(session);
	const entries = await transcript(
		env,
		session.workspace as SessionId,
		"Bed Light is on.",
	);
	const results = entries.flatMap(({ model }) =>
		(model ?? []).flatMap((message) =>
			message.role === "toolResult"
				? [{ isError: message.isError, content: message.content }]
				: [],
		),
	);
	assert.deepEqual(results, [
		{
			isError: true,
			content: [
				{
					type: "text",
					text: "Assist tool unavailable. Do not assume the action happened.",
				},
			],
		},
		{ isError: false, content: [{ type: "text", text: '{"state":"on"}' }] },
	]);

	const followUp = await runAssist({
		...connection,
		offer: assistOffer({ conversationId, tools: [otherTool] }),
	});
	assert.deepEqual(followUp, {
		reply: { kind: "reply", text: "Follow-up complete." },
		code: 1005,
		toolCalls: [
			{ kind: "tool_call", callId: "1", name: otherTool.name, arguments: {} },
		],
	});
});

test("an active conversation rejects an overlapping turn and accepts a later one", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createConversationProfile(env, [
		callAnswer("ha_assist", { name: stateTool.name, arguments: args }),
		"First reply.",
		"Later reply.",
	]);
	const { headers } = await pairProfile(env, profile.thing);
	const connection = { url: profile.socketUrl, headers };
	const conversationId = "active-chat";
	const first = holdStateToolResult({
		...connection,
		offer: assistOffer({ conversationId, tools: [stateTool] }),
	});

	let overlapping: Awaited<ReturnType<typeof runAssist>>;
	try {
		await first.waitForTool();
		overlapping = await runAssist({
			...connection,
			offer: assistOffer({
				conversationId,
				messages: [{ role: "user", text: "Can you answer while busy?" }],
			}),
		});
	} finally {
		first.release();
	}

	assert.deepEqual((await first.result).reply, {
		kind: "reply",
		text: "First reply.",
	});
	assert.deepEqual(overlapping, {
		reply: { kind: "provider_failed" },
		code: 1005,
		toolCalls: [],
	});
	const sessions = (await assistSessions(env, 1)).map(
		({ workspace }) => workspace,
	);
	assert.equal(sessions.length, 1);

	const later = await runAssist({
		...connection,
		offer: assistOffer({
			conversationId,
			messages: [{ role: "user", text: "How about now?" }],
		}),
	});
	assert.deepEqual(later.reply, { kind: "reply", text: "Later reply." });
	assert.deepEqual(
		(await assistSessions(env, 1)).map(({ workspace }) => workspace),
		sessions,
	);
});

for (const { name, firstId, secondId } of [
	{
		name: "a pairing can start a separate conversation while another is active",
		firstId: "first-chat",
		secondId: "second-chat",
	},
	{
		name: "turns without conversation IDs can run concurrently in separate sessions",
		firstId: undefined,
		secondId: undefined,
	},
]) {
	test(name, async (t) => {
		const env = await createRoamFixture(t);
		const reply = { kind: "reply", text: "Bed Light is on." };
		const profile = await createConversationProfile(env, [
			callAnswer("ha_assist", { name: stateTool.name, arguments: args }),
			reply.text,
		]);
		const { headers } = await pairProfile(env, profile.thing);
		const connection = { url: profile.socketUrl, headers };
		const first = holdStateToolResult({
			...connection,
			offer: assistOffer({ conversationId: firstId, tools: [stateTool] }),
		});

		let second: Awaited<ReturnType<typeof runAssist>>;
		try {
			await first.waitForTool();
			second = await runAssist({
				...connection,
				offer: assistOffer({ conversationId: secondId, tools: [stateTool] }),
				onToolCall: () => state,
			});
		} finally {
			first.release();
		}

		assert.deepEqual((await first.result).reply, reply);
		assert.deepEqual(second.reply, reply);
		assert.equal((await assistSessions(env, 2)).length, 2);
	});
}

test("an uncertain action result fails the turn without replaying the action", async (t) => {
	const env = await createRoamFixture(t);
	const action = callAnswer("ha_assist", {
		name: stateTool.name,
		arguments: args,
	});
	const profile = await createConversationProfile(env, [
		action,
		action,
		"Action complete.",
	]);
	const { headers } = await pairProfile(env, profile.thing);

	const result = await runAssist({
		url: profile.socketUrl,
		headers,
		offer: assistOffer({ tools: [stateTool] }),
		onToolCall: () => ({
			data: { error: "Action outcome is unknown. Do not retry automatically." },
			error: true,
		}),
	});

	assert.deepEqual(result, {
		reply: { kind: "provider_failed" },
		code: 1005,
		toolCalls: [
			{ kind: "tool_call", callId: "1", name: stateTool.name, arguments: args },
		],
	});
});
