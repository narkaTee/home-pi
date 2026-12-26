import { createMemo, For, Show } from "solid-js";
import type { Block, Message } from "../../../session-client";
import type { ToolActivity } from "../conversation-state";
import ChatMessage from "./ChatMessage";
import { savedToolResults } from "./chat-tool-results";
import type { OpenImagePreview } from "./ImageViewer";
import ToolCallBlock from "./ToolCallBlock";
import styles from "./Transcript.module.css";

export default function ChatTranscript(props: {
	messages: Message[];
	partial?: Message;
	tools: Record<string, ToolActivity>;
	imageUrl?: (id: string) => string;
	openPreview?: OpenImagePreview;
}) {
	const saved = createMemo(() => savedToolResults(props.messages));
	const savedResult = (call: Block) => saved().results.get(call);
	const liveTool = (id: string) => props.tools[id];
	return (
		<>
			<section
				class={styles.transcript}
				data-chat-transcript
				aria-label="Transcript"
				tabindex={-1}
			>
				<For
					each={props.messages.filter(
						(item) => item.role !== "system" && !saved().inline.has(item),
					)}
				>
					{(item) => (
						<ChatMessage
							message={item}
							imageUrl={props.imageUrl}
							openPreview={props.openPreview}
							savedResult={savedResult}
							liveTool={liveTool}
						/>
					)}
				</For>
				<Show when={props.partial}>
					{(item) => (
						<ChatMessage
							message={item()}
							imageUrl={props.imageUrl}
							partial
							openPreview={props.openPreview}
							savedResult={savedResult}
							liveTool={liveTool}
						/>
					)}
				</Show>
			</section>
			<Show when={Object.keys(props.tools).length}>
				<section class={styles.toolActivity} aria-label="Tool activity">
					<h3>Tool activity</h3>
					<For each={Object.values(props.tools)}>
						{(tool) => (
							<ToolCallBlock
								name={tool.name}
								status={tool.status}
								input={tool.args}
								output={tool.output}
							/>
						)}
					</For>
				</section>
			</Show>
		</>
	);
}
