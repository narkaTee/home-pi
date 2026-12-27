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

export interface TurnOptions {
	tools?: TurnTools;
	systemPrompt?: string;
}

const promptEntry = "home-pi:system-prompt-override";

export function createTurnExtension() {
	let api: ExtensionAPI;
	let current: (TurnOptions & { lease: symbol }) | undefined;
	const registered = new Set<string>();
	return {
		factory(pi: ExtensionAPI) {
			api = pi;
			pi.on("before_agent_start", (event, ctx) => {
				const systemPrompt = current?.systemPrompt;
				const previous = ctx.sessionManager
					.getBranch()
					.findLast(
						(entry) =>
							entry.type === "custom" && entry.customType === promptEntry,
					);
				const recorded = previous?.type === "custom" ? previous.data : null;
				if (recorded !== (systemPrompt ?? null))
					pi.appendEntry(promptEntry, systemPrompt ?? null);
				if (systemPrompt !== undefined) return { systemPrompt };
				if (current?.tools?.prompt)
					event.systemPromptOptions.sections.remote_tools =
						current.tools.prompt;
			});
		},
		install(options: TurnOptions) {
			const lease = Symbol();
			const turn = options.tools;
			const tools = turn?.tools ?? [];
			const names = tools.map((tool) => tool.name);
			const existing = new Set(api.getAllTools().map(({ name }) => name));
			if (names.some((name) => existing.has(name) && !registered.has(name)))
				throw new Error("Remote tool name conflicts with a profile tool");
			for (const tool of tools) {
				const { name } = tool;
				api.registerTool({
					name,
					label: tool.name,
					description: tool.description,
					parameters: tool.parameters as ToolDefinition["parameters"],
					defaultActive: false,
					executionMode: "sequential",
					async execute(_id, args, signal) {
						if (!turn || current?.lease !== lease)
							throw new Error("Remote tool is no longer available");
						if (!args || typeof args !== "object" || Array.isArray(args))
							throw new Error("Invalid remote tool arguments");
						const result = await turn.call(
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
			current = { ...options, lease };
			return () => {
				current = undefined;
				api.setActiveTools(
					api.getActiveTools().filter((name) => !registered.has(name)),
				);
			};
		},
	};
}
