import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	INVITE_PATH,
	type SessionId,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	AgentConversation,
	ROOT_MAIN,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { WebSocket } from "ws";
import { Profile } from "../contract.ts";

async function stagePlugin(t: TestContext) {
	const plugin = await mkdtemp(join(tmpdir(), "home-pi-profiles-"));
	t.after(() => rm(plugin, { recursive: true, force: true }));
	await cp(fileURLToPath(new URL("../", import.meta.url)), plugin, {
		recursive: true,
		filter: (path) => !["node_modules", "test"].includes(basename(path)),
	});
	// Roam accepts an installed package, not a symlink into a workspace.
	const installed = join(plugin, "node_modules", "@home-pi", "protocol");
	await mkdir(installed, { recursive: true });
	for (const name of ["package.json", "generated"])
		await cp(
			new URL(`../../protocol/${name}`, import.meta.url),
			join(installed, name),
			{ recursive: true },
		);
	return plugin;
}

test("paired Assist reuses its private session and scopes tools to each turn", async (t) => {
	const plugin = await stagePlugin(t);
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
			{
				workspace,
				by: person,
				script: [
					callAnswer("ha_assist", { name: "ha__not_offered", arguments: {} }),
					callAnswer("ha_assist", {
						name: "ha__test_state",
						arguments: { name: "Bed Light" },
					}),
					"Bed Light is on.",
					callAnswer("ha_assist", { name: "ha__test_state", arguments: {} }),
					callAnswer("ha_assist", { name: "ha__another_tool", arguments: {} }),
					"I understood your follow-up.",
				],
			},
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
		const redeem = (url = invite.url) =>
			fetch(origin + INVITE_PATH, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					token: url.split("#")[1],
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
		const calls: unknown[] = [];
		const socketRun = (
			id: string,
			messages = input,
			beforeSend?: () => Promise<unknown>,
			toolResult = { data: { state: "on" } as object, error: false },
			conversationId = "ha-chat-1",
			offeredTool = "ha__test_state",
			auth = headers,
		) =>
			new Promise<{ answer?: unknown; code: number }>((resolve, reject) => {
				const socket = new WebSocket(
					`${path.replace("http:", "ws:")}${id}/conversation/ws`,
					{ headers: auth, handshakeTimeout: 5000 },
				);
				const timer = setTimeout(() => socket.terminate(), 10_000);
				let answer: unknown;
				socket.once("open", () => {
					void Promise.resolve(beforeSend?.())
						.then(() => {
							socket.send(
								JSON.stringify({
									kind: "run",
									conversationId,
									messages,
									prompt: "",
									tools: [
										{
											name: offeredTool,
											description: "Read the light",
											parameters: { type: "object" },
										},
									],
								}),
							);
						})
						.catch(reject);
				});
				socket.on("message", (frame) => {
					const decoded = JSON.parse(frame.toString());
					if (decoded.kind === "tool_call") {
						calls.push(decoded);
						socket.send(
							JSON.stringify({
								kind: "tool_result",
								callId: decoded.callId,
								...toolResult,
							}),
						);
					} else answer = decoded;
				});
				socket.once("error", reject);
				socket.once("close", (code) => {
					clearTimeout(timer);
					resolve({ answer, code });
				});
			});
		assert.deepEqual(await socketRun(thing), {
			answer: { kind: "reply", text: "Bed Light is on." },
			code: 1005,
		});
		assert.deepEqual(calls, [
			{
				kind: "tool_call",
				callId: "1",
				name: "ha__test_state",
				arguments: { name: "Bed Light" },
			},
		]);
		const parent = withTicks(
			await client.get(Workspace, { workspace }, context),
			"present",
		);
		assert.ok(parent);
		const sessionIds = async (count: number) => {
			const children = await until(
				parent.children,
				({ rows }) =>
					rows.filter(({ name }) => name === "Home Pi Assist").length >= count,
				within("saved Assist sessions", context),
			);
			const sessions = children.rows.filter(
				({ name }) => name === "Home Pi Assist",
			);
			assert.equal(sessions.length, count);
			for (const { presence } of sessions) {
				assert.equal(presence.kind, "present");
				assert.equal(presence.access.private, true);
			}
			return sessions.map(({ workspace }) => workspace);
		};
		const sessions = await sessionIds(1);
		const read = withTicks(
			await client.get(
				AgentConversation,
				{
					session: sessions[0] as SessionId,
					conversation: ROOT_MAIN,
				},
				context,
			),
			"read",
		);
		assert.ok(read);
		const entriesOf = (view: unknown) =>
			(view as { entries?: readonly EntryRecord[] } | null)?.entries ?? [];
		const view = await until(
			read.view,
			(view) =>
				entriesOf(view).some((entry) =>
					entry.model?.some(
						(message) =>
							message.role === "assistant" && message.stopReason === "stop",
					),
				),
			within("completed Assist transcript", context),
		);
		const results = entriesOf(view).flatMap((entry) =>
			(entry.model ?? []).flatMap((message) =>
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
		assert.deepEqual(
			await socketRun(
				thing,
				[
					...input,
					{ role: "assistant", text: "Bed Light is on." },
					{ role: "user", text: "Yes, that one." },
				],
				undefined,
				undefined,
				"ha-chat-1",
				"ha__another_tool",
			),
			{
				answer: { kind: "reply", text: "I understood your follow-up." },
				code: 1005,
			},
		);
		assert.deepEqual(await sessionIds(1), sessions);
		assert.deepEqual(
			calls.slice(1),
			[
				{
					kind: "tool_call",
					callId: "1",
					name: "ha__another_tool",
					arguments: {},
				},
			],
			"only the current turn tool is authorized",
		);
		const continued = await until(
			read.view,
			(view) =>
				JSON.stringify(entriesOf(view)).includes(
					"I understood your follow-up.",
				),
			within("continued Assist transcript", context),
		);
		const transcript = JSON.stringify(entriesOf(continued));
		assert.ok(transcript.includes("Yes, that one."));
		assert.ok(!transcript.includes("Prior dialogue"));
		assert.deepEqual(
			await socketRun(
				thing,
				input,
				undefined,
				{
					data: {
						error: "Action outcome is unknown. Do not retry automatically.",
					},
					error: true,
				},
				"ha-chat-2",
			),
			{ answer: { kind: "provider_failed" }, code: 1005 },
		);
		assert.equal(calls.length, 3);
		await sessionIds(2);

		const secondInvite = await share.invite(
			{ target: { thing }, role: "viewer", uses: 1 },
			context,
		);
		const secondPairing = await redeem(secondInvite.url);
		assert.equal(secondPairing.status, 200);
		const secondToken = (await secondPairing.json()).token;
		assert.deepEqual(
			await socketRun(
				thing,
				input,
				undefined,
				undefined,
				"ha-chat-1",
				undefined,
				{ Authorization: `Bearer ${secondToken}` },
			),
			{ answer: { kind: "reply", text: "Bed Light is on." }, code: 1005 },
		);
		await sessionIds(3);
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
