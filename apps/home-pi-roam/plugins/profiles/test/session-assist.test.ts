import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { AssistBridge } from "../assist-socket.ts";
import { sessionAssist } from "../session-assist.ts";

const session = "session" as SessionId;
const other = "other" as SessionId;
const request = "request";
const name = "ha__turn_on";
const call = { id: "first", name, args: { name: "Bed light" } };
const success = { data: { success: true }, error: false };
const unavailable = { kind: "unavailable" };
const tool = {
	name,
	description: "Turn on a light",
	parameters: { type: "object" },
};

function setup(dispatch: AssistBridge["call"]) {
	const bridge = sessionAssist();
	const socket = new AbortController();
	const worker = new AbortController();
	const assist = {
		prompt: "",
		tools: [tool],
		call: dispatch,
		signal: socket.signal,
	};
	const lease = bridge.open(session, request, assist, socket.signal);
	assert.ok(lease);
	return { assist, bridge, lease, socket, worker: worker.signal };
}

test("only the current session and request can dispatch an offered tool", async () => {
	let count = 0;
	const { assist, bridge, lease, socket, worker } = setup(async () => {
		count++;
		return success;
	});
	assert.equal(bridge.open(session, "new", assist, socket.signal), undefined);
	assert.deepEqual(
		await bridge.call(other, request, call, worker),
		unavailable,
	);
	assert.deepEqual(
		await bridge.call(session, "old", call, worker),
		unavailable,
	);
	assert.deepEqual(
		await bridge.call(session, request, { ...call, name: "bash" }, worker),
		unavailable,
	);
	assert.equal(count, 0);
	assert.deepEqual(await bridge.call(session, request, call, worker), {
		kind: "result",
		...success,
	});
	lease.close();
	const next = bridge.open(session, "new", assist, socket.signal);
	assert.ok(next);
	assert.deepEqual(
		await bridge.call(session, request, call, worker),
		unavailable,
	);
	assert.equal(count, 1);
	next.close();
});

test("a repeated call closes the lease without replaying the action", async () => {
	let count = 0;
	const { bridge, lease, worker } = setup(async () => {
		count++;
		return success;
	});
	assert.deepEqual(await bridge.call(session, request, call, worker), {
		kind: "result",
		...success,
	});
	assert.deepEqual(
		await bridge.call(session, request, call, worker),
		unavailable,
	);
	assert.deepEqual(
		await bridge.call(session, request, { ...call, id: "second" }, worker),
		unavailable,
	);
	assert.equal(lease.failed, true);
	assert.equal(count, 1);
});

for (const outcome of [
	"uncertain reply",
	"thrown error",
	"socket closed",
] as const) {
	test(`dispatch stops after ${outcome}`, async () => {
		let count = 0;
		const { bridge, lease, socket, worker } = setup(async () => {
			count++;
			if (outcome === "socket closed") socket.abort();
			if (outcome === "thrown error") throw new Error("private details");
			return {
				data: {
					error: "Action outcome is unknown. Do not retry automatically.",
				},
				error: true,
			};
		});
		assert.deepEqual(
			await bridge.call(session, request, call, worker),
			unavailable,
		);
		assert.deepEqual(
			await bridge.call(session, request, { ...call, id: "second" }, worker),
			unavailable,
		);
		assert.equal(lease.failed, true);
		assert.equal(count, 1);
	});
}
