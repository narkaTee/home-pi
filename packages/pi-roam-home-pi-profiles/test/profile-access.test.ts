import assert from "node:assert/strict";
import { test } from "node:test";
import { type ThingId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { Profile } from "../contract.ts";
import { assistOffer, assistTool, runAssist } from "./support/assist-client.ts";
import {
	createConversationProfile,
	createProfile,
	inviteViewer,
	pairProfile,
} from "./support/profiles.ts";
import {
	createRoamFixture,
	type RoamFixture,
	workspaceShare,
} from "./support/roam-fixture.ts";

async function pairingPrincipal(env: RoamFixture, token: string) {
	const principal = await env.server.host.root(
		async (ctx) => (await ctx.get(SignIns, {})).verify(token, ctx),
		env.context,
	);
	assert.ok(principal?.kind === "person");
	return principal;
}

async function revokeProfileGrant(
	env: RoamFixture,
	thing: ThingId,
	token: string,
) {
	const { person } = await pairingPrincipal(env, token);
	await workspaceShare(env).unsetRole(
		{ thing, party: { kind: "person", person } },
		env.context,
	);
}

test("a profile invitation can only be redeemed once", async (t) => {
	const env = await createRoamFixture(t);
	const { thing } = await createProfile(env);
	const redeem = await inviteViewer(env, thing);

	const response = await redeem();
	assert.equal(response.status, 200);
	const { open } = await response.json();
	assert.equal(open, `/w/${env.workspace}/t/${thing}`);
	assert.equal((await redeem()).status, 403);
});

test("a paired viewer sees the renamed descriptor but cannot read or edit settings", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createConversationProfile(env);
	const rename = withTicks(env.place, "rename");
	assert.ok(rename);
	await rename.renameThing(
		{ thing: profile.thing, name: "Living Room" },
		env.context,
	);
	await until(
		profile.ref.name,
		(name) => name === "Living Room",
		within("renamed profile", env.context),
	);
	const { token, headers } = await pairProfile(env, profile.thing);

	assert.equal((await fetch(profile.url)).status, 401);
	const descriptor = await fetch(profile.url, { headers });
	assert.equal(descriptor.status, 200);
	assert.deepEqual(await descriptor.json(), {
		name: "Living Room",
		kind: "conversation",
	});

	const guest = await env.server.client(
		await pairingPrincipal(env, token),
		env.context,
	);
	const ref = await guest.get(
		Profile.contract,
		{ workspace: env.workspace, thing: profile.thing },
		env.context,
	);
	assert.ok(withTicks(ref, "connect"));
	assert.equal(withTicks(ref, "read"), undefined);
	assert.equal(withTicks(ref, "edit"), undefined);
});

test("a pairing does not grant access to another profile in the same workspace", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createConversationProfile(env);
	const other = await createProfile(env, "Private Profile");
	const { headers } = await pairProfile(env, profile.thing);

	assert.equal((await fetch(other.url, { headers })).status, 404);
	assert.deepEqual(await runAssist({ url: other.socketUrl, headers }), {
		code: 1008,
		reply: undefined,
		toolCalls: [],
	});
});

test("the old HTTP conversation endpoint is not exposed", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createConversationProfile(env);
	const { headers } = await pairProfile(env, profile.thing);

	assert.equal(
		(await fetch(`${profile.url}/conversation`, { method: "POST", headers }))
			.status,
		404,
	);
});

test("revoking a profile grant hides the descriptor and rejects Assist runs", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createConversationProfile(env);
	const { token, headers } = await pairProfile(env, profile.thing);

	await revokeProfileGrant(env, profile.thing, token);

	assert.equal((await fetch(profile.url, { headers })).status, 404);
	assert.deepEqual(await runAssist({ url: profile.socketUrl, headers }), {
		code: 1008,
		reply: undefined,
		toolCalls: [],
	});
});

test("revoking a profile grant lets the active turn finish but rejects the next turn", async (t) => {
	const env = await createRoamFixture(t);
	const tools = [assistTool("ha__temperature"), assistTool("ha__humidity")];
	const reply = "Temperature and humidity checked.";
	const profile = await createConversationProfile(env, [
		...tools.map(({ name }) =>
			callAnswer("ha_assist", { name, arguments: {} }),
		),
		reply,
	]);
	const { token, headers } = await pairProfile(env, profile.thing);
	const connection = {
		url: profile.socketUrl,
		headers,
		offer: assistOffer({ conversationId: "ha-chat-1", tools }),
	};

	const current = await runAssist({
		...connection,
		onToolCall: async ({ callId }) => {
			if (callId === "1") {
				await revokeProfileGrant(env, profile.thing, token);
				assert.equal((await fetch(profile.url, { headers })).status, 404);
			}
			return { data: { value: 21 }, error: false };
		},
	});

	assert.deepEqual(
		current.toolCalls.map(({ name }) => name),
		tools.map(({ name }) => name),
	);
	assert.deepEqual(current.reply, { kind: "reply", text: reply });
	assert.deepEqual(await runAssist(connection), {
		code: 1008,
		reply: undefined,
		toolCalls: [],
	});
});

test("revoking a sign-in after upgrade rejects the run", async (t) => {
	const env = await createRoamFixture(t);
	const profile = await createConversationProfile(env);
	const { token, headers } = await pairProfile(env, profile.thing);
	const { person, signIn } = await pairingPrincipal(env, token);
	assert.ok(signIn);

	const result = await runAssist({
		url: profile.socketUrl,
		headers,
		beforeSend: async () => {
			const revoked = await env.server.host.root(
				async (ctx) =>
					(await ctx.get(SignIns, {})).revoke({ person, signIn }, ctx),
				env.context,
			);
			assert.equal(revoked, true);
		},
	});

	assert.deepEqual(result, { code: 1008, reply: undefined, toolCalls: [] });
});
