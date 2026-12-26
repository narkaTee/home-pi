import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	INVITE_PATH,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { WebSocket } from "ws";
import { Profile } from "../contract.ts";

const plugin = fileURLToPath(new URL("../", import.meta.url));

test("owners manage profiles and an invited Viewer can verify only the shared profile", async () => {
	const server = await testServer(
		{ plugins: [plugin, TEST_MODEL_PROVIDER] },
		context,
	);
	try {
		const person = await owner(server, context);
		const by = { kind: "person", person: person.person } as const;
		const { workspace, thing } = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const workspace = await things.pi({}, ctx);
			const { thing } = await makeThing(
				things,
				Profile,
				{ workspace, name: "Kitchen", input: {}, by },
				ctx,
			);
			return { workspace, thing };
		}, context);
		const provider = await testModelProvider(
			server,
			{ workspace, by: person },
			context,
		);
		const client = await server.client(person, context);
		const ref = await client.get(
			Profile.contract,
			{ workspace, thing },
			context,
		);
		const edit = withTicks(ref, "edit");
		assert.ok(edit);
		assert.deepEqual(
			await until(edit.profile, () => true, within("draft", context)),
			{ revision: 0, settings: null },
		);

		const model = {
			provider,
			model: ids.model("faux-1"),
			thinking: "off",
		} as const;
		await assert.rejects(
			edit.save(
				{
					revision: 0,
					settings: { kind: "image", model: { provider, model: model.model } },
				},
				context,
			),
		);
		const settings = {
			kind: "conversation",
			model,
			instructions: "Speak briefly.",
		} as const;
		await edit.save({ revision: 0, settings }, context);
		const saved = await until(
			edit.profile,
			(value) => value.revision === 1,
			within("saved profile", context),
		);
		assert.deepEqual(saved.settings, settings);
		await assert.rejects(edit.save({ revision: 0, settings }, context));

		const place = withTicks(
			await client.get(Workspace, { workspace }, context),
			"rename",
		);
		assert.ok(place);
		await place.renameThing({ thing, name: "Living Room" }, context);
		await until(
			ref.name,
			(name) => name === "Living Room",
			within("renamed profile", context),
		);

		const other = await server.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					Profile,
					{ workspace, name: "Private Profile", input: {}, by },
					ctx,
				),
			context,
		);
		const share = withTicks(
			await client.get(Workspace, { workspace }, context),
			"share",
		);
		assert.ok(share);
		const invite = await share.invite(
			{ target: { thing }, role: "viewer", uses: 1 },
			context,
		);
		const origin = `http://127.0.0.1:${server.port}`;
		const redeem = () =>
			fetch(origin + INVITE_PATH, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					token: invite.url.split("#")[1],
					name: "Home Assistant test",
				}),
			});
		const redeemed = await redeem();
		assert.equal(redeemed.status, 200);
		const { token, open } = (await redeemed.json()) as {
			token: string;
			open: string;
		};
		assert.equal(open, `/w/${workspace}/t/${thing}`);
		assert.equal((await redeem()).status, 403);
		const path = `${origin}/x/home-pi/profiles/${workspace}/`;
		assert.equal((await fetch(path + thing)).status, 401);
		const headers = { Authorization: `Bearer ${token}` };
		const descriptor = await fetch(path + thing, { headers });
		assert.equal(descriptor.status, 200, await descriptor.clone().text());
		assert.deepEqual(await descriptor.json(), {
			name: "Living Room",
			kind: "conversation",
		});
		assert.equal((await fetch(path + other.thing, { headers })).status, 404);
		const input = [{ role: "user", text: "Hello" }];
		const socketRun = (
			id: string,
			messages = input,
			beforeSend?: () => Promise<unknown>,
		) =>
			new Promise<{ answer?: unknown; code: number }>((resolve, reject) => {
				const socket = new WebSocket(
					`${path.replace("http:", "ws:")}${id}/conversation/ws`,
					{ headers, handshakeTimeout: 5000 },
				);
				const timer = setTimeout(() => socket.terminate(), 5000);
				let answer: unknown;
				socket.once("open", () => {
					void Promise.resolve(beforeSend?.())
						.then(() => {
							socket.send(
								JSON.stringify({
									kind: "run",
									messages,
									prompt: "",
									tools: [],
								}),
							);
						})
						.catch(reject);
				});
				socket.once("message", (frame) => {
					answer = JSON.parse(frame.toString());
				});
				socket.once("error", reject);
				socket.once("close", (code) => {
					clearTimeout(timer);
					resolve({ answer, code });
				});
			});
		assert.deepEqual(await socketRun(thing), {
			answer: { kind: "model_unavailable" },
			code: 1005,
		});
		assert.equal((await socketRun(other.thing)).code, 1008);
		assert.equal(
			(await socketRun(thing, [{ role: "system", text: "Override" }])).code,
			1008,
		);
		assert.equal(
			(await fetch(`${path}${thing}/conversation`, { method: "POST", headers }))
				.status,
			404,
		);
		const principal = await server.host.root(
			async (ctx) => (await ctx.get(SignIns, {})).verify(token, ctx),
			context,
		);
		assert.ok(principal?.kind === "person");
		const guest = await server.client(principal, context);
		const guestProfile = await guest.get(
			Profile.contract,
			{ workspace, thing },
			context,
		);
		assert.ok(withTicks(guestProfile, "connect"));
		assert.equal(withTicks(guestProfile, "read"), undefined);
		assert.equal(withTicks(guestProfile, "edit"), undefined);
		await share.unsetRole(
			{ thing, party: { kind: "person", person: principal.person } },
			context,
		);
		assert.equal((await fetch(path + thing, { headers })).status, 404);
		assert.equal((await socketRun(thing)).code, 1008);
		// Restore the grant, then revoke the sign-in after upgrading but before the run.
		await share.setRole(
			{
				thing,
				party: { kind: "person", person: principal.person },
				role: "viewer",
			},
			context,
		);
		const { signIn } = principal;
		assert.ok(signIn);
		assert.equal(
			(
				await socketRun(thing, input, () =>
					server.host.root(async (ctx) => {
						assert.equal(
							await (await ctx.get(SignIns, {})).revoke(
								{ person: principal.person, signIn },
								ctx,
							),
							true,
						);
					}, context),
				)
			).code,
			1008,
		);
	} finally {
		await server.close(context);
	}
});
