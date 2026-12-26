import type {
	AssistantMessage,
	Message,
	Tool,
} from "@earendil-works/pi-roam/v1/server";
import type { ConversationAnswer } from "./contract.ts";

const MAX_TOOL_CALLS = 8;
const failed = { kind: "provider_failed" } as const;

export type AssistToolRunner = {
	tools: readonly Tool[];
	call: (
		name: string,
		args: object,
		signal: AbortSignal,
	) => Promise<{ data: object; error: boolean }>;
};

export type ModelStep = (
	messages: readonly Message[],
	signal: AbortSignal,
) => Promise<AssistantMessage>;

/** Execute model steps and offered Assist calls sequentially; never retry a dispatch. */
export async function runAssist({
	messages: history,
	assist,
	signal,
	step,
}: {
	messages: readonly Message[];
	assist: AssistToolRunner;
	signal: AbortSignal;
	step: ModelStep;
}): Promise<ConversationAnswer> {
	const messages = [...history];
	const offered = new Set(assist.tools.map((tool) => tool.name));
	const seen = new Set<string>();
	try {
		// Eight tool calls at most, plus one model step for the final reply.
		for (let round = 0; round <= MAX_TOOL_CALLS; round++) {
			if (signal.aborted) return failed;
			const answer = await step(messages, signal);
			if (signal.aborted) return failed;
			if (answer.stopReason !== "toolUse") {
				if (answer.stopReason !== "stop" && answer.stopReason !== "length")
					return failed;
				const text = answer.content
					.flatMap((part) => (part.type === "text" ? [part.text] : []))
					.join("")
					.trim();
				return text ? { kind: "reply", text } : failed;
			}
			const calls = answer.content.filter((part) => part.type === "toolCall");
			if (
				!calls.length ||
				seen.size + calls.length > MAX_TOOL_CALLS ||
				round === MAX_TOOL_CALLS
			)
				return failed;
			// Check every ID in this response before any call can have side effects.
			for (const call of calls) {
				if (seen.has(call.id)) return failed;
				seen.add(call.id);
			}
			messages.push(answer);
			for (const call of calls) {
				if (signal.aborted) return failed;
				const { data, error } =
					call.argumentsError || !offered.has(call.name)
						? {
								data: { error: "Invalid or unavailable Assist tool" },
								error: true,
							}
						: await assist.call(call.name, call.arguments, signal);
				if (signal.aborted) return failed;
				if (
					error &&
					"error" in data &&
					typeof data.error === "string" &&
					data.error.startsWith("Action outcome is unknown")
				)
					return failed;
				messages.push({
					role: "toolResult",
					toolCallId: call.id,
					toolName: call.name,
					content: [{ type: "text", text: JSON.stringify(data) }],
					isError: error,
					timestamp: Date.now(),
				});
			}
		}
	} catch {
		// Model and tool exceptions can contain private input or provider credentials.
		return failed;
	}
	return failed;
}
