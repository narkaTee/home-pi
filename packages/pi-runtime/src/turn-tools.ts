import type {
	ExtensionAPI,
	ToolDefinition,
} from "@earendil-works/pi-coding-agent";

export interface TurnTool {
	name: string;
	description: string;
	parameters: Record<string, unknown>;
}

export interface TurnToolResult {
	data: Record<string, unknown>;
	error: boolean;
}

export interface TurnTools {
	tools: TurnTool[];
	prompt: string;
	call(
		name: string,
		args: Record<string, unknown>,
		signal?: AbortSignal,
	): Promise<TurnToolResult>;
	close(): void;
}

export function createTurnToolExtension() {
	let api: ExtensionAPI;
	let current: { turn: TurnTools; lease: symbol } | undefined;
	const registered = new Set<string>();
	return {
		factory(pi: ExtensionAPI) {
			api = pi;
			pi.on("before_agent_start", (event) => {
				if (current?.turn.prompt)
					event.systemPromptOptions.sections.remote_tools = current.turn.prompt;
			});
		},
		install(turn: TurnTools) {
			const lease = Symbol();
			const names = turn.tools.map((tool) => tool.name);
			const existing = new Set(api.getAllTools().map(({ name }) => name));
			if (names.some((name) => existing.has(name) && !registered.has(name)))
				throw new Error("Remote tool name conflicts with a profile tool");
			for (const tool of turn.tools) {
				const { name } = tool;
				api.registerTool({
					name,
					label: tool.name,
					description: tool.description,
					parameters: tool.parameters as ToolDefinition["parameters"],
					defaultActive: false,
					executionMode: "sequential",
					async execute(_id, args, signal) {
						if (current?.lease !== lease)
							throw new Error("Remote tool is no longer available");
						if (!args || typeof args !== "object" || Array.isArray(args))
							throw new Error("Invalid remote tool arguments");
						const result = await current.turn.call(
							tool.name,
							args as Record<string, unknown>,
							signal,
						);
						return {
							content: [{ type: "text", text: JSON.stringify(result.data) }],
							details: result.data,
							isError: result.error,
						};
					},
				});
				registered.add(name);
			}
			api.setActiveTools([
				...api.getActiveTools().filter((name) => !registered.has(name)),
				...names,
			]);
			current = { turn, lease };
			return () => {
				current = undefined;
				api.setActiveTools(
					api.getActiveTools().filter((name) => !registered.has(name)),
				);
			};
		},
	};
}
