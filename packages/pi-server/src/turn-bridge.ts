import type { TurnTool, TurnToolResult, TurnTools } from "@home-pi/pi-runtime";
import type {
	SessionCommand,
	SessionToolCallFrame,
} from "@home-pi/protocol/session";

type ToolReply = Omit<
	Extract<SessionCommand, { op: "tool_result" }>,
	"id" | "op"
>;

export function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

export class InvalidRemoteToolOffer extends Error {}

export function parseTurnTools(value: unknown): {
	tools: TurnTool[];
	prompt: string;
} {
	if (
		!isRecord(value) ||
		typeof value.prompt !== "string" ||
		!Array.isArray(value.tools)
	)
		throw new InvalidRemoteToolOffer(
			"Expected a remote tool offer with a text prompt and a tools array.",
		);
	if (value.tools.length > 200)
		throw new InvalidRemoteToolOffer(
			`Received ${value.tools.length} remote tools. The bridge limit is 200.`,
		);
	const names = new Set<string>();
	const tools = value.tools.map((tool, index): TurnTool => {
		if (!isRecord(tool) || typeof tool.name !== "string" || !tool.name)
			throw new InvalidRemoteToolOffer(
				`Remote tool #${index + 1} must have a nonempty name.`,
			);
		const label = JSON.stringify(
			tool.name.length > 80 ? `${tool.name.slice(0, 77)}...` : tool.name,
		);
		// OpenAI limits function names to 64 characters. This is the final name, including any client prefix.
		if (tool.name.length > 64)
			throw new InvalidRemoteToolOffer(
				`Remote tool ${label} has a name of ${tool.name.length} characters. The bridge limit is 64.`,
			);
		if (!/^[a-zA-Z0-9_-]+$/.test(tool.name))
			throw new InvalidRemoteToolOffer(
				`Remote tool ${label} must use only ASCII letters, digits, underscores or hyphens.`,
			);
		if (names.has(tool.name))
			throw new InvalidRemoteToolOffer(
				`Remote tool ${label} was offered more than once.`,
			);
		if (typeof tool.description !== "string")
			throw new InvalidRemoteToolOffer(
				`Remote tool ${label} must have a text description.`,
			);
		if (!isRecord(tool.parameters) || tool.parameters.type !== "object")
			throw new InvalidRemoteToolOffer(
				`Remote tool ${label} must have an object parameter schema.`,
			);
		names.add(tool.name);
		return {
			name: tool.name,
			description: tool.description,
			parameters: tool.parameters,
		};
	});
	return { tools, prompt: value.prompt };
}

const unavailable = (message: string): TurnToolResult => ({
	error: true,
	data: { error: message },
});
const unknownOutcome = () =>
	unavailable("Remote tool outcome is unknown. Do not retry automatically.");

export function createTurnBridge(
	turn: ReturnType<typeof parseTurnTools>,
	scope: { turnId: string; profileId: string; sessionId: string },
	send: (frame: SessionToolCallFrame) => void,
): TurnTools & { accept(frame: ToolReply): boolean } {
	const names = new Set(turn.tools.map(({ name }) => name));
	const pending = new Map<string, (result: TurnToolResult) => void>();
	let closed = false;
	let nextId = 0;
	return {
		...turn,
		async call(name, args, signal) {
			if (closed || signal?.aborted || !names.has(name))
				return unavailable("Remote tool is unavailable for this turn.");
			const callId = String(++nextId);
			return new Promise((resolve) => {
				const abort = () => finish(unknownOutcome());
				const timeout = setTimeout(abort, 20_000);
				const finish = (result: TurnToolResult) => {
					if (!pending.delete(callId)) return;
					clearTimeout(timeout);
					signal?.removeEventListener("abort", abort);
					resolve(result);
				};
				pending.set(callId, finish);
				signal?.addEventListener("abort", abort, { once: true });
				send({ kind: "tool_call", ...scope, callId, name, arguments: args });
			});
		},
		accept(frame) {
			if (
				frame.turnId !== scope.turnId ||
				frame.profileId !== scope.profileId ||
				frame.sessionId !== scope.sessionId
			)
				return false;
			const finish = pending.get(frame.callId);
			if (!finish) return false;
			finish({ error: frame.result.error, data: frame.result.data });
			return true;
		},
		close() {
			closed = true;
			for (const finish of pending.values()) finish(unknownOutcome());
		},
	};
}
