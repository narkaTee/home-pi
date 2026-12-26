import type { Block, Message } from "../../../session-client";
import { generatedImageId } from "./ToolCallBlock";

function parseToolText(text: string): unknown {
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return text;
	}
}

export function textOutput(
	content: Message["content"],
): { value: unknown } | undefined {
	if (typeof content === "string") return { value: parseToolText(content) };
	if (
		!content?.length ||
		!content.every(
			(block) => block.type === "text" && typeof block.text === "string",
		)
	)
		return;
	const values = content.map((block) => parseToolText(block.text ?? ""));
	return { value: values.length === 1 ? values[0] : values };
}

export type SavedToolResult = {
	message: Message;
	output?: { value: unknown };
	error?: string;
	inline: boolean;
};

export function savedToolResults(messages: Message[]) {
	const calls = new Map<string, Block>();
	const results = new Map<Block, SavedToolResult>();
	const inline = new Set<Message>();
	for (const message of messages) {
		if (message.role === "assistant" && Array.isArray(message.content)) {
			for (const block of message.content) {
				if (block.type === "toolCall" && block.id) calls.set(block.id, block);
			}
		}
		if (message.role !== "toolResult" || !message.toolCallId) continue;
		const call = calls.get(message.toolCallId);
		if (!call || results.has(call)) continue;
		const output = textOutput(message.content);
		const error =
			message.errorMessage ||
			(message.isError ? "Tool call failed." : undefined);
		const handled = Boolean(output || generatedImageId(message));
		results.set(call, { message, output, error, inline: handled });
		if (handled) inline.add(message);
	}
	return { results, inline };
}
