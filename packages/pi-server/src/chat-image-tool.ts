import type { TurnTools } from "@home-pi/pi-runtime";

const name = "home_pi_generate_image";
const definition = {
	name,
	description:
		"Generate an image for this conversation. To refine a previously generated image, pass its image ID or 'latest' as referenceImageId and describe what to change and what to preserve. The user sees the result in the web interface; this tool does not return the pixels to you.",
	parameters: {
		type: "object",
		properties: {
			prompt: {
				type: "string",
				description: "Describe the desired image or edit.",
			},
			referenceImageId: {
				type: "string",
				description:
					"Optional ID of a generated image in this conversation, or 'latest'. Omit to generate a new image from text only.",
			},
		},
		required: ["prompt"],
		additionalProperties: false,
	},
};

export function withChatImageTool(
	generate: (
		prompt: string,
		reference?: string,
		signal?: AbortSignal,
	) => Promise<{ imageId: string; model: string }>,
	remote?: TurnTools,
): TurnTools {
	return {
		tools: [
			definition,
			...(remote?.tools.filter((tool) => tool.name !== name) ?? []),
		],
		prompt: remote?.prompt ?? "",
		async call(toolName, args, signal) {
			if (toolName !== name && remote)
				return remote.call(toolName, args, signal);
			const { prompt, referenceImageId } = args;
			if (
				typeof prompt !== "string" ||
				!prompt.trim() ||
				(referenceImageId !== undefined && typeof referenceImageId !== "string")
			)
				return {
					data: {
						error: "Provide a prompt and, optionally, a reference image ID.",
					},
					error: true,
				};
			try {
				return {
					data: await generate(prompt, referenceImageId, signal),
					error: false,
				};
			} catch (error) {
				const code = error instanceof Error ? error.message : "";
				const message =
					code === "IMAGE_MODEL_UNAVAILABLE" ||
					code === "MODEL_AMBIGUOUS" ||
					code === "Profile not found"
						? "The linked image generation profile is unavailable."
						: code === "IMAGE_INPUT_UNSUPPORTED"
							? "The linked image model does not accept reference images."
							: code === "IMAGE_REFERENCE_NOT_FOUND"
								? "That image was not found in this conversation."
								: "Could not generate an image.";
				return { data: { error: message }, error: true };
			}
		},
		close() {
			remote?.close();
		},
	};
}
