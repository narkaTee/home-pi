import assert from "node:assert/strict";
import { test } from "node:test";
import { createTurnBridge } from "../src/turn-bridge.js";

const scope = { turnId: "turn", profileId: "default", sessionId: "session" };
const offer = {
	prompt: "",
	tools: [
		{
			name: "timer",
			description: "Start a timer",
			parameters: { type: "object" },
		},
	],
};

test("closing the Assist socket makes pending outcomes unknown and prevents further calls", async () => {
	const frames: unknown[] = [];
	const bridge = createTurnBridge(offer, scope, (frame) => frames.push(frame));
	const pending = bridge.call("timer", { seconds: 5 });
	const reply = { ...scope, callId: "1", result: { data: {}, error: false } };
	assert.equal(bridge.accept({ ...reply, turnId: "other" }), false);
	assert.equal(bridge.accept({ ...reply, sessionId: "other" }), false);
	bridge.close();
	assert.match(String((await pending).data.error), /outcome is unknown/);
	assert.equal(bridge.accept(reply), false);
	assert.match(
		String((await bridge.call("timer", {})).data.error),
		/unavailable/,
	);
	assert.equal(frames.length, 1);
});
