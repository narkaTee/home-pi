import assert from "node:assert/strict";
import { createSession } from "@home-pi/pi-runtime";
import { createPiServices, createServer } from "../src/index.js";
import { test } from "./fixtures.js";

const toolName = "home_pi_generate_image";

test("chat refines saved images after reopening and keeps pixels out of Pi messages", async ({
	store,
}) => {
	const target = await store.createProfile("Image generator");
	const base64 = Buffer.from("image bytes").toString("base64");
	const generated = {
		type: "image" as const,
		data: base64,
		mimeType: "image/png",
	};
	let calls = 0;
	const replies: Array<{ imageId?: string; error?: string }> = [];
	const services = createPiServices(store, {
		imageGenerator: async (profile, text, images) => {
			assert.equal(profile.profileDir, store.profileDir(target.id));
			calls++;
			assert.deepEqual(images, text === "More flames" ? [generated] : []);
			return { image: generated, model: "test-image" };
		},
		sessionFactory: async (profile, options) => {
			const session = await createSession(profile, options);
			session.prompt = async (text) => {
				const tool = session.getToolDefinition(toolName);
				if (text === "Disabled") {
					assert.ok(!session.getActiveToolNames().includes(toolName));
					return;
				}
				assert.ok(tool && session.getActiveToolNames().includes(toolName));
				const referenceImageId =
					text === "More flames"
						? "latest"
						: text === "Other chat"
							? replies[0]?.imageId
							: undefined;
				const args = {
					prompt: text,
					...(referenceImageId && { referenceImageId }),
				};
				const result = await tool.execute(
					"image-call",
					args,
					undefined,
					undefined,
					{} as Parameters<typeof tool.execute>[4],
				);
				assert.ok(result.content.every((part) => part.type === "text"));
				assert.ok(!JSON.stringify(result).includes(base64));
				replies.push(result.details as (typeof replies)[number]);
				session.sessionManager.appendMessage({
					role: "user",
					content: text,
					timestamp: Date.now(),
				});
				session.sessionManager.appendMessage({
					role: "toolResult",
					toolName,
					toolCallId: "image-call",
					content: result.content,
					details: result.details,
					isError: result.isError ?? false,
					timestamp: Date.now(),
				});
			};
			return session;
		},
	});
	await using app = await createServer({
		store,
		...services,
		access: {
			allowRequest: () => true,
			authorize: (req, operation) =>
				operation !== "session:observe" || req.headers["x-no-observe"] !== "1",
		},
	});
	const { sessions } = services;
	const { sessionId } = await sessions.createSession("default");
	async function turn(id: string, text: string) {
		const done = Promise.withResolvers<string>();
		const unsubscribe = sessions.subscribe((event) => {
			if (event.sessionId === id && event.type === "turn_finished")
				done.resolve((event.event as { status: string }).status);
		});
		try {
			await sessions.startTurn("default", id, text);
			assert.equal(await done.promise, "completed");
		} finally {
			unsubscribe();
		}
	}
	const imagePath = (id: string, imageId: string | undefined) =>
		`/api/profiles/default/sessions/${id}/images/${imageId}`;
	await turn(sessionId, "Disabled");
	assert.equal(calls, 0);
	await store.updateProfile("default", "Default", target.id);
	await turn(sessionId, "Draw a race car");
	assert.ok(replies[0]?.imageId);
	await sessions.closeProfileSessions("default");
	await sessions.openSession("default", sessionId);
	const history = sessions.sessionSnapshot("default", sessionId);
	assert.ok(JSON.stringify(history).includes(replies[0].imageId));
	assert.ok(!JSON.stringify(history).includes(base64));
	await turn(sessionId, "More flames");
	assert.ok(replies[1]?.imageId);
	assert.notEqual(replies[0].imageId, replies[1].imageId);
	const first = imagePath(sessionId, replies[0].imageId);
	const second = imagePath(sessionId, replies[1].imageId);
	for (const url of [first, second]) {
		const response = await app.inject({ url });
		assert.equal(response.statusCode, 200);
		assert.equal(response.headers["content-type"], "image/png");
		assert.deepEqual(response.rawPayload, Buffer.from(base64, "base64"));
		assert.equal(
			(await app.inject({ url, headers: { "x-no-observe": "1" } })).statusCode,
			403,
		);
	}
	const other = await sessions.createSession("default");
	await turn(other.sessionId, "Other chat");
	assert.match(replies[2]?.error ?? "", /not found in this conversation/);
	assert.equal(
		(await app.inject(imagePath(other.sessionId, replies[0].imageId)))
			.statusCode,
		404,
	);
	await store.deleteProfile(target.id);
	await turn(sessionId, "Draw again");
	assert.match(replies[3]?.error ?? "", /profile is unavailable/);
	assert.equal(calls, 2);
	await store.updateProfile("default", "Default", null);
	await turn(sessionId, "Disabled");
	await sessions.deleteSession("default", sessionId);
	for (const url of [first, second])
		assert.equal((await app.inject(url)).statusCode, 404);
});
