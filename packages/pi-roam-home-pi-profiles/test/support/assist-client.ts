import {
	isRoamAssistAnswer,
	isRoamAssistToolCall,
	type RoamAssistAnswer,
	type RoamAssistRun,
	type RoamAssistToolCall,
	type RoamAssistToolResult,
} from "@home-pi/protocol/roam-assist";
import { WebSocket } from "ws";

export function assistOffer(
	options: Partial<Omit<RoamAssistRun, "kind">> = {},
): RoamAssistRun {
	return {
		kind: "run",
		messages: [{ role: "user", text: "Hello" }],
		prompt: "",
		tools: [],
		...options,
	};
}

export function assistTool(name: string): RoamAssistRun["tools"][number] {
	return {
		name,
		description: "Test Assist tool",
		parameters: { type: "object" },
	};
}

type ToolResult = Pick<RoamAssistToolResult, "data" | "error">;

export async function runAssist({
	url,
	headers,
	offer = assistOffer(),
	beforeSend,
	onToolCall,
}: {
	url: string;
	headers?: Record<string, string>;
	offer?: RoamAssistRun;
	beforeSend?: () => Promise<void>;
	onToolCall?: (call: RoamAssistToolCall) => ToolResult | Promise<ToolResult>;
}) {
	const socket = new WebSocket(url, { headers, handshakeTimeout: 5000 });
	const toolCalls: RoamAssistToolCall[] = [];
	let reply: RoamAssistAnswer | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const code = await new Promise<number>((resolve, reject) => {
			timer = setTimeout(
				() => reject(new Error("Timed out waiting for Assist socket to close")),
				10_000,
			);
			socket.on("error", reject);
			socket.once("close", resolve);
			socket.once("open", () => {
				void Promise.resolve()
					.then(async () => {
						await beforeSend?.();
						socket.send(JSON.stringify(offer));
					})
					.catch(reject);
			});
			socket.on("message", (frame) => {
				void Promise.resolve()
					.then(async () => {
						const decoded: unknown = JSON.parse(frame.toString());
						if (isRoamAssistToolCall(decoded)) {
							toolCalls.push(decoded);
							if (!onToolCall)
								throw new Error(`Unexpected Assist tool call: ${decoded.name}`);
							const result = await onToolCall(decoded);
							socket.send(
								JSON.stringify({
									kind: "tool_result",
									callId: decoded.callId,
									...result,
								}),
							);
						} else if (isRoamAssistAnswer(decoded) && !reply) {
							reply = decoded;
						} else {
							throw new Error(`Unexpected Assist frame: ${frame.toString()}`);
						}
					})
					.catch(reject);
			});
		});
		return { reply, code, toolCalls };
	} finally {
		clearTimeout(timer);
		if (socket.readyState !== WebSocket.CLOSED) socket.terminate();
	}
}
