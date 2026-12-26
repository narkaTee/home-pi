import { For, Show } from "solid-js";
import type { Block, Message } from "../../../session-client";
import type { ToolActivity } from "../conversation-state";
import { type SavedToolResult, textOutput } from "./chat-tool-results";
import type { OpenImagePreview } from "./ImageViewer";
import ThinkingBlock from "./ThinkingBlock";
import ToolCallBlock, { generatedImageId } from "./ToolCallBlock";
import transcript from "./Transcript.module.css";
import styles from "./TranscriptActivity.module.css";
import { TranscriptImageBlock } from "./TranscriptImage";

export default function ChatMessage(props: {
	message: Message;
	partial?: boolean;
	imageUrl?: (id: string) => string;
	openPreview?: OpenImagePreview;
	savedResult: (call: Block) => SavedToolResult | undefined;
	liveTool: (id: string) => ToolActivity | undefined;
}) {
	if (generatedImageId(props.message)) {
		return (
			<article class={styles.chatMessage}>
				<ToolCallBlock
					name={props.message.toolName ?? "Tool result"}
					result={props.message}
					output={textOutput(props.message.content)?.value}
					imageUrl={props.imageUrl}
					openPreview={props.openPreview}
				/>
			</article>
		);
	}
	return (
		<article class={styles.chatMessage}>
			<h3>
				{props.message.role === "toolResult"
					? (props.message.toolName ?? "Tool result")
					: props.message.role}
			</h3>
			{typeof props.message.content === "string" ? (
				<div class={transcript.responseText}>{props.message.content}</div>
			) : (
				<For each={props.message.content ?? []}>
					{(block) => {
						if (block.type === "text")
							return <div class={transcript.responseText}>{block.text}</div>;
						if (block.type === "image")
							return (
								<TranscriptImageBlock
									block={block}
									alt="Attachment"
									label="Open attached image"
									filename="attachment"
									openPreview={props.openPreview}
								/>
							);
						if (block.type === "thinking")
							return <ThinkingBlock text={block.thinking} />;
						if (block.type === "toolCall") {
							const result = () => props.savedResult(block);
							const live = () =>
								block.id ? props.liveTool(block.id) : undefined;
							return (
								<ToolCallBlock
									name={block.name ?? "Tool call"}
									input={
										block.arguments === undefined
											? live()?.args
											: block.arguments
									}
									output={result() ? result()?.output?.value : live()?.output}
									outputMessage={
										result() && !result()?.inline
											? "See the tool result in the transcript."
											: undefined
									}
									error={
										result()?.error ??
										(live()?.status === "failed"
											? "Tool call failed."
											: undefined)
									}
									status={result() ? undefined : live()?.status}
									result={result()?.message}
									imageUrl={props.imageUrl}
									openPreview={props.openPreview}
									open={props.partial}
								/>
							);
						}
						return (
							<details>
								<summary>{block.type}</summary>
								<pre>{JSON.stringify(block, null, 2)}</pre>
							</details>
						);
					}}
				</For>
			)}
			<Show when={props.message.errorMessage}>
				<p class="status error">{props.message.errorMessage}</p>
			</Show>
		</article>
	);
}
