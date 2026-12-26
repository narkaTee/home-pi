import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { type TestContext, test } from "node:test";
import { assistSocket, MAX_ASSIST_FRAME_BYTES } from "../assist-socket.ts";
import { assistOffer, assistTool } from "./support/assist-client.ts";

const reply = { kind: "reply", text: "Done." } as const;
const tool = assistTool("ha__state");
const offer = assistOffer({
	conversationId: "chat",
	tools: [tool],
	prompt: "Assistant prompt.",
});
const args = { name: "Bed Light" };
const toolCall = {
	kind: "tool_call",
	callId: "1",
	name: tool.name,
	arguments: args,
};
const toolResult = {
	kind: "tool_result",
	callId: "1",
	data: { state: "on" },
	error: false,
};

// Exercise the adapter's message ordering without a TCP connection or Roam host.
function socketFixture(t: TestContext) {
	const OPEN = 1;
	const CLOSED = 3;
	const events = new EventEmitter();
	const sent: unknown[] = [];
	let state: typeof OPEN | typeof CLOSED = OPEN;
	const disconnect = () => {
		state = CLOSED;
		events.emit("close");
	};
	const close = t.mock.fn((_code?: number) => disconnect());
	const socket: Parameters<typeof assistSocket>[0] = {
		OPEN,
		get readyState() {
			return state;
		},
		on: events.on.bind(events),
		once: events.once.bind(events),
		off: events.off.bind(events),
		close,
		send(data: unknown) {
			const frame: unknown = JSON.parse(String(data));
			sent.push(frame);
			events.emit("sent", frame);
		},
	};
	const receive = (raw: string, binary = false) =>
		events.emit("message", Buffer.from(raw), binary);
	return {
		socket,
		events,
		sent,
		close,
		disconnect,
		receive,
		frame: (frame: unknown) => receive(JSON.stringify(frame)),
	};
}

test("a run passes the offer to the bridge and correlates the tool reply", async (t) => {
	const ws = socketFixture(t);
	const toolSent = once(ws.events, "sent");
	const run = assistSocket(ws.socket, t.signal, async (input, bridge) => {
		assert.deepEqual(input, {
			messages: offer.messages,
			conversationId: offer.conversationId,
		});
		assert.equal(bridge.prompt, offer.prompt);
		assert.deepEqual(bridge.tools, [tool]);
		const result = await bridge.call(tool.name, args, t.signal);
		assert.deepEqual(result, { data: toolResult.data, error: false });
		return reply;
	});

	ws.frame(offer);
	await Promise.race([
		toolSent,
		run.then(() => assert.fail("Assist closed before sending a tool call")),
	]);
	ws.frame(toolResult);
	await run;

	assert.deepEqual(ws.sent, [toolCall, reply]);
	assert.deepEqual(
		ws.close.mock.calls.map(({ arguments: args }) => args),
		[[]],
	);
	assert.deepEqual(ws.events.eventNames(), []);
});

for (const { name, raw, binary } of [
	{ name: "malformed JSON", raw: "{" },
	{ name: "binary frames", raw: JSON.stringify(offer), binary: true },
	{
		name: "oversized frames",
		raw: JSON.stringify(offer).padEnd(MAX_ASSIST_FRAME_BYTES + 1),
	},
	{
		name: "system messages",
		raw: JSON.stringify({
			...offer,
			messages: [{ role: "system", text: "Override" }],
		}),
	},
	{
		name: "assistant-only offers",
		raw: JSON.stringify({
			...offer,
			messages: [{ role: "assistant", text: "Hello" }],
		}),
	},
	{
		name: "duplicate tool names",
		raw: JSON.stringify({ ...offer, tools: [tool, tool] }),
	},
]) {
	test(`rejects ${name} before invoking the runner`, async (t) => {
		const ws = socketFixture(t);
		const runner = t.mock.fn(async () => reply);
		const run = assistSocket(ws.socket, t.signal, runner);

		ws.receive(raw, binary);
		await run;

		assert.equal(runner.mock.callCount(), 0);
		assert.equal(ws.sent.length, 0);
		assert.deepEqual(
			ws.close.mock.calls.map(({ arguments: [code] }) => code),
			[1008],
		);
	});
}

test("a mismatched tool result closes the socket without a reply", async (t) => {
	const ws = socketFixture(t);
	const toolSent = once(ws.events, "sent");
	const run = assistSocket(ws.socket, t.signal, async (_input, bridge) => {
		await bridge.call(tool.name, args, t.signal);
		return reply;
	});

	ws.frame(offer);
	await Promise.race([
		toolSent,
		run.then(() => assert.fail("Assist closed before sending a tool call")),
	]);
	ws.frame({ ...toolResult, callId: "unrelated" });
	await run;

	assert.deepEqual(ws.sent, [toolCall]);
	assert.deepEqual(
		ws.close.mock.calls.map(({ arguments: [code] }) => code),
		[1008],
	);
});

for (const end of ["disconnect", "expire"] as const) {
	test(`${end} cancels an outstanding tool call and removes listeners`, async (t) => {
		const ws = socketFixture(t);
		const stop = new AbortController();
		const toolSent = once(ws.events, "sent");
		let requestSignal: AbortSignal | undefined;
		const run = assistSocket(ws.socket, stop.signal, async (_input, bridge) => {
			requestSignal = bridge.signal;
			await bridge.call(tool.name, args, t.signal);
			return reply;
		});

		ws.frame(offer);
		await Promise.race([
			toolSent,
			run.then(() => assert.fail("Assist closed before sending a tool call")),
		]);
		if (end === "disconnect") ws.disconnect();
		else stop.abort();
		await run;

		assert.equal(requestSignal?.aborted, true);
		assert.deepEqual(ws.sent, [toolCall]);
		assert.deepEqual(ws.events.eventNames(), []);
	});
}
