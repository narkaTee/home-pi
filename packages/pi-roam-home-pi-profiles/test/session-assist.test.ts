import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { AssistBridge } from "../assist-socket.ts";
import { sessionAssist } from "../session-assist.ts";

const session = "session" as SessionId;
const request = "request";
const name = "ha__turn_on";
const call = { id: "first", name, args: { name: "Bed light" } };
const success = { data: { success: true }, error: false };
const result = { kind: "result", ...success };
const unavailable = { kind: "unavailable" };

function openLease(
	t: TestContext,
	dispatch: AssistBridge["call"] = async () => success,
) {
	const bridge = sessionAssist();
	const socket = new AbortController();
	const assist = {
		prompt: "",
		tools: [
			{ name, description: "Turn on a light", parameters: { type: "object" } },
		],
		call: t.mock.fn(dispatch),
		signal: socket.signal,
	};
	const lease = bridge.open(session, request, assist, socket.signal);
	assert.ok(lease);
	t.after(() => lease.close());
	return {
		assist,
		bridge,
		lease,
		socket,
		dispatch: (input = call) => bridge.call(session, request, input, t.signal),
	};
}

test("only the current session and request can dispatch an offered tool", async (t) => {
	const { assist, bridge, dispatch } = openLease(t);

	assert.deepEqual(
		await bridge.call("other" as SessionId, request, call, t.signal),
		unavailable,
	);
	assert.deepEqual(
		await bridge.call(session, "old", call, t.signal),
		unavailable,
	);
	assert.deepEqual(
		await dispatch({ ...call, name: "ha__not_offered" }),
		unavailable,
	);
	assert.equal(assist.call.mock.callCount(), 0);

	assert.deepEqual(await dispatch(), result);
	assert.equal(assist.call.mock.callCount(), 1);
});

test("a session can open a new lease only after the previous lease is closed", async (t) => {
	const { assist, bridge, dispatch, lease, socket } = openLease(t);
	assert.equal(bridge.open(session, "next", assist, socket.signal), undefined);

	lease.close();
	const next = bridge.open(session, "next", assist, socket.signal);
	assert.ok(next);
	t.after(() => next.close());
	assert.deepEqual(await dispatch(), unavailable);
	assert.deepEqual(await bridge.call(session, "next", call, t.signal), result);
});

test("a repeated call fails the lease without replaying the action", async (t) => {
	const { assist, dispatch, lease } = openLease(t);

	assert.deepEqual(await dispatch(), result);
	assert.deepEqual(await dispatch(), unavailable);
	assert.deepEqual(await dispatch({ ...call, id: "second" }), unavailable);
	assert.equal(lease.failed, true);
	assert.equal(assist.call.mock.callCount(), 1);
});

test("the ninth call fails the lease before it reaches Assist", async (t) => {
	const { assist, dispatch, lease } = openLease(t);

	for (let i = 0; i < 8; i++) {
		assert.deepEqual(await dispatch({ ...call, id: String(i) }), result);
	}
	assert.deepEqual(await dispatch({ ...call, id: "ninth" }), unavailable);
	assert.equal(lease.failed, true);
	assert.equal(assist.call.mock.callCount(), 8);
});

test("a concurrent call invalidates the lease without dispatching a second action", async (t) => {
	const pending = Promise.withResolvers<typeof success>();
	const { assist, dispatch, lease } = openLease(t, () => pending.promise);

	const first = dispatch();
	const second = await dispatch({ ...call, id: "second" });
	pending.resolve(success);

	assert.deepEqual(second, unavailable);
	assert.deepEqual(await first, unavailable);
	assert.equal(lease.failed, true);
	assert.equal(assist.call.mock.callCount(), 1);
});

for (const { name, dispatch } of [
	{
		name: "an uncertain reply",
		dispatch: async () => ({
			data: { error: "Action outcome is unknown. Do not retry automatically." },
			error: true,
		}),
	},
	{
		name: "a thrown error",
		dispatch: async () => {
			throw new Error("private details");
		},
	},
]) {
	test(`dispatch stops after ${name}`, async (t) => {
		const lease = openLease(t, dispatch);

		assert.deepEqual(await lease.dispatch(), unavailable);
		assert.deepEqual(
			await lease.dispatch({ ...call, id: "second" }),
			unavailable,
		);
		assert.equal(lease.lease.failed, true);
		assert.equal(lease.assist.call.mock.callCount(), 1);
	});
}

test("a socket disconnect discards a pending success and prevents further dispatch", async (t) => {
	const pending = Promise.withResolvers<typeof success>();
	const { assist, dispatch, lease, socket } = openLease(
		t,
		() => pending.promise,
	);
	const first = dispatch();

	socket.abort();
	pending.resolve(success);

	assert.deepEqual(await first, unavailable);
	assert.deepEqual(await dispatch({ ...call, id: "second" }), unavailable);
	assert.equal(lease.failed, true);
	assert.equal(assist.call.mock.callCount(), 1);
});
