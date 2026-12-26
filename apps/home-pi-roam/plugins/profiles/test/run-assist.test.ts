import assert from "node:assert/strict";
import { test } from "node:test";
import type {
	AssistantMessage,
	Message,
	ToolCall,
} from "@earendil-works/pi-roam/v1/server";
import { type ModelStep, runAssist } from "../run-assist.ts";

const history: readonly Message[] = Object.freeze([
	{ role: "user", content: "Turn on Bed Light if it is off", timestamp: 0 },
]);
const tools = ["ha__get_state", "ha__turn_on"].map((name) => ({
	name,
	description: name,
	parameters: { type: "object" },
}));
const usage = {
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function tool(id: string, name = "ha__get_state"): ToolCall {
	return { type: "toolCall", id, name, arguments: { name: "Bed Light" } };
}

function reply(...content: AssistantMessage["content"]): AssistantMessage {
	return {
		role: "assistant",
		api: "openai-responses",
		provider: "openai",
		model: "scripted",
		timestamp: 0,
		usage,
		content,
		stopReason: content.some((part) => part.type === "toolCall")
			? "toolUse"
			: "stop",
	};
}

function script(...answers: AssistantMessage[]) {
	const inputs: Message[][] = [];
	const step: ModelStep = async (messages) => {
		inputs.push([...messages]);
		const answer = answers[inputs.length - 1];
		assert.ok(answer, "unexpected model step");
		return answer;
	};
	return { step, inputs };
}

function toolResults(messages: readonly Message[]) {
	return messages.flatMap((message) =>
		message.role === "toolResult"
			? [
					{
						id: message.toolCallId,
						name: message.toolName,
						content: message.content,
						error: message.isError,
					},
				]
			: [],
	);
}

const resultText = (data: object) => [
	{ type: "text", text: JSON.stringify(data) },
];

test("passes each tool result back to the model and returns only the final reply", async () => {
	const model = script(
		reply(tool("state")),
		reply(tool("switch", "ha__turn_on")),
		reply({ type: "text", text: "Bed Light is on." }),
	);
	const calls: string[] = [];
	const controller = new AbortController();
	const result = await runAssist({
		messages: history,
		signal: controller.signal,
		step: model.step,
		assist: {
			tools,
			call: async (name, args, signal) => {
				assert.equal(signal, controller.signal);
				assert.deepEqual(args, { name: "Bed Light" });
				calls.push(name);
				return {
					data: { state: name === "ha__get_state" ? "off" : "on" },
					error: false,
				};
			},
		},
	});
	assert.deepEqual(result, { kind: "reply", text: "Bed Light is on." });
	assert.equal(history.length, 1);
	assert.deepEqual(calls, ["ha__get_state", "ha__turn_on"]);
	const first = {
		id: "state",
		name: "ha__get_state",
		content: resultText({ state: "off" }),
		error: false,
	};
	const second = {
		id: "switch",
		name: "ha__turn_on",
		content: resultText({ state: "on" }),
		error: false,
	};
	assert.deepEqual(model.inputs.map(toolResults), [
		[],
		[first],
		[first, second],
	]);
});

test("returns a known tool failure to the model without repeating the action", async () => {
	const data = { error: "Light is unavailable" };
	const model = script(
		reply(tool("state")),
		reply(tool("switch", "ha__turn_on")),
		reply({ type: "text", text: "The light is unavailable." }),
	);
	const calls: string[] = [];
	const result = await runAssist({
		messages: history,
		signal: new AbortController().signal,
		step: model.step,
		assist: {
			tools,
			call: async (name) => {
				calls.push(name);
				return name === "ha__turn_on"
					? { data, error: true }
					: { data: { state: "off" }, error: false };
			},
		},
	});
	assert.deepEqual(result, {
		kind: "reply",
		text: "The light is unavailable.",
	});
	assert.deepEqual(calls, ["ha__get_state", "ha__turn_on"]);
	assert.deepEqual(toolResults(model.inputs[2] ?? []).at(-1), {
		id: "switch",
		name: "ha__turn_on",
		content: resultText(data),
		error: true,
	});
});

for (const mode of ["disconnect", "unknown outcome", "exception"] as const) {
	test(`stops before another action or model step after ${mode}`, async () => {
		const controller = new AbortController();
		const model = script(
			reply(tool("first", "ha__turn_on"), tool("second", "ha__turn_on")),
		);
		let calls = 0;
		const result = await runAssist({
			messages: history,
			signal: controller.signal,
			step: model.step,
			assist: {
				tools,
				call: async () => {
					calls++;
					if (mode === "exception")
						throw new Error("internal error must not reach HA");
					if (mode === "unknown outcome")
						return {
							data: {
								error: "Action outcome is unknown. Do not retry automatically.",
							},
							error: true,
						};
					controller.abort();
					return { data: { state: "on" }, error: false };
				},
			},
		});
		assert.deepEqual(result, { kind: "provider_failed" });
		assert.equal(calls, 1);
		assert.equal(model.inputs.length, 1);
	});
}

test("rejects a duplicate or oversized tool batch before any dispatch", async () => {
	for (const batch of [
		[tool("1"), tool("1")],
		Array.from({ length: 9 }, (_, id) => tool(String(id))),
	]) {
		const model = script(reply(...batch));
		let calls = 0;
		const answer = await runAssist({
			messages: history,
			signal: new AbortController().signal,
			step: model.step,
			assist: {
				tools,
				call: async () => {
					calls++;
					return { data: {}, error: false };
				},
			},
		});
		assert.deepEqual(answer, { kind: "provider_failed" });
		assert.equal(calls, 0);
		assert.equal(model.inputs.length, 1);
	}
});
