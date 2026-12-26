import { checkValue, type Static } from "@earendil-works/pi-roam/v1";
import type { Tool, WebSocketHandle } from "@earendil-works/pi-roam/v1/server";
import { type ConversationAnswer, ConversationInput } from "./contract.ts";

export const MAX_ASSIST_FRAME_BYTES = 256 * 1024;

export type AssistBridge = {
	prompt: string;
	tools: Tool[];
	signal: AbortSignal;
	call: (
		name: string,
		args: object,
		signal: AbortSignal,
	) => Promise<{ data: object; error: boolean }>;
};

function record(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** One run per socket. Only one frame is expected at a time. */
export async function assistSocket(
	socket: WebSocketHandle,
	signal: AbortSignal,
	run: (
		input: Static<typeof ConversationInput>,
		bridge: AssistBridge,
	) => Promise<ConversationAnswer>,
): Promise<void> {
	let receive: ((frame: unknown) => void) | undefined;
	let reject: ((error: Error) => void) | undefined;
	const closed = new AbortController();
	const requestSignal = AbortSignal.any([signal, closed.signal]);
	const cancel = () => {
		closed.abort();
		const fail = reject;
		receive = undefined;
		reject = undefined;
		fail?.(new Error("Assist connection closed"));
	};
	const expire = () => {
		cancel();
		if (socket.readyState === socket.OPEN)
			socket.close(1008, "Assist request expired");
	};
	const onMessage = (
		data: { toString(): string; byteLength?: number },
		binary: boolean,
	) => {
		if (!receive || binary || (data.byteLength ?? 0) > MAX_ASSIST_FRAME_BYTES) {
			socket.close(1008, "Unexpected Assist frame");
			cancel();
			return;
		}
		try {
			const frame: unknown = JSON.parse(data.toString());
			const deliver = receive;
			receive = undefined;
			reject = undefined;
			deliver(frame);
		} catch {
			socket.close(1008, "Invalid Assist frame");
			cancel();
		}
	};
	const next = () =>
		new Promise<unknown>((resolve, fail) => {
			if (requestSignal.aborted || socket.readyState !== socket.OPEN)
				return fail(new Error("Assist connection closed"));
			receive = resolve;
			reject = fail;
		});
	socket.on("message", onMessage);
	socket.once("close", cancel);
	socket.on("error", expire);
	signal.addEventListener("abort", expire, { once: true });
	try {
		const frame = await next();
		if (
			!record(frame) ||
			frame.kind !== "run" ||
			typeof frame.prompt !== "string" ||
			frame.prompt.length > 48_000 ||
			!Array.isArray(frame.tools) ||
			frame.tools.length > 64
		)
			throw new Error("Invalid Assist offer");
		const input = { messages: frame.messages };
		if (checkValue(ConversationInput, input) !== undefined)
			throw new Error("Invalid conversation");
		const body = input as Static<typeof ConversationInput>;
		if (body.messages.at(-1)?.role !== "user")
			throw new Error("Expected final user message");
		const tools: Tool[] = [];
		const names = new Set<string>();
		for (const tool of frame.tools) {
			if (
				!record(tool) ||
				typeof tool.name !== "string" ||
				!/^ha__[a-zA-Z0-9_-]{1,60}$/.test(tool.name) ||
				names.has(tool.name) ||
				typeof tool.description !== "string" ||
				tool.description.length > 4096 ||
				!record(tool.parameters) ||
				tool.parameters.type !== "object"
			)
				throw new Error("Invalid Assist tool");
			names.add(tool.name);
			tools.push({
				name: tool.name,
				description: tool.description,
				parameters: tool.parameters,
			});
		}
		let count = 0;
		const answer = await run(body, {
			prompt: frame.prompt,
			tools,
			signal: requestSignal,
			call: async (name, args, callSignal) => {
				if (callSignal.aborted || !names.has(name))
					throw new Error("Tool not available");
				const callId = String(++count);
				const outgoing = JSON.stringify({
					kind: "tool_call",
					callId,
					name,
					arguments: args,
				});
				if (Buffer.byteLength(outgoing) > MAX_ASSIST_FRAME_BYTES)
					throw new Error("Assist tool call too large");
				const waiting = next();
				const onAbort = expire;
				callSignal.addEventListener("abort", onAbort, { once: true });
				try {
					socket.send(outgoing);
					const result = await waiting;
					if (
						!record(result) ||
						result.kind !== "tool_result" ||
						result.callId !== callId ||
						!record(result.data) ||
						typeof result.error !== "boolean"
					)
						throw new Error("Invalid Assist tool result");
					return { data: result.data, error: result.error };
				} finally {
					callSignal.removeEventListener("abort", onAbort);
				}
			},
		});
		if (!requestSignal.aborted && socket.readyState === socket.OPEN)
			socket.send(JSON.stringify(answer));
	} catch {
		if (socket.readyState === socket.OPEN)
			socket.close(1008, "Assist request rejected");
	} finally {
		socket.off("message", onMessage);
		socket.off("close", cancel);
		socket.off("error", expire);
		signal.removeEventListener("abort", expire);
		if (socket.readyState === socket.OPEN) socket.close();
	}
}
