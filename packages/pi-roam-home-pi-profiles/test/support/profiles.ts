import assert from "node:assert/strict";
import {
	INVITE_PATH,
	type ThingId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { Profile, type ProfileSettings } from "../../contract.ts";
import { type RoamFixture, workspaceShare } from "./roam-fixture.ts";

export async function createProfile(env: RoamFixture, name = "Kitchen") {
	const { server, person, workspace, client, context } = env;
	const { thing } = await server.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				Profile,
				{
					workspace,
					name,
					input: {},
					by: { kind: "person", person: person.person },
				},
				ctx,
			),
		context,
	);
	const ref = await client.get(Profile.contract, { workspace, thing }, context);
	const edit = withTicks(ref, "edit");
	assert.ok(edit, "fixture owner can edit the profile");
	const url = `${env.origin}/x/home-pi/profiles/${workspace}/${thing}`;
	return {
		thing,
		ref,
		edit,
		url,
		socketUrl: `${url.replace(/^http:/, "ws:")}/conversation/ws`,
	};
}

export async function conversationSettings(
	env: RoamFixture,
	script?: readonly string[],
) {
	const provider = await testModelProvider(
		env.server,
		{
			workspace: env.workspace,
			by: env.person,
			script,
		},
		env.context,
	);
	return {
		kind: "conversation",
		model: { provider, model: ids.model("faux-1"), thinking: "off" },
		instructions: "Speak briefly.",
	} as const satisfies ProfileSettings;
}

export async function createConversationProfile(
	env: RoamFixture,
	script?: readonly string[],
) {
	const profile = await createProfile(env);
	const settings = await conversationSettings(env, script);
	await profile.edit.save({ revision: 0, settings }, env.context);
	await until(
		profile.edit.profile,
		({ revision }) => revision === 1,
		env.context,
	);
	return profile;
}

export async function inviteViewer(env: RoamFixture, thing: ThingId) {
	const { url } = await workspaceShare(env).invite(
		{ target: { thing }, role: "viewer", uses: 1 },
		env.context,
	);
	return () =>
		fetch(env.origin + INVITE_PATH, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				token: new URL(url, env.origin).hash.slice(1),
				name: "Home Assistant test",
			}),
		});
}

export async function pairProfile(env: RoamFixture, thing: ThingId) {
	const redeem = await inviteViewer(env, thing);
	const response = await redeem();
	assert.equal(response.status, 200, "fixture invitation can be redeemed");
	const { token } = (await response.json()) as { token: string };
	assert.ok(token);
	return { token, headers: { Authorization: `Bearer ${token}` } };
}
