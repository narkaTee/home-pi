import { For, Show } from "solid-js";
import { imageMimeTypes, type Message } from "../../../session-client";
import type { ToolActivity } from "../conversation-state";

function TranscriptMessage(props: { message: Message; partial?: boolean }) {
	return (
		<article class="chat-message">
			<h3>
				{props.message.role === "toolResult"
					? (props.message.toolName ?? "Tool result")
					: props.message.role}
			</h3>
			{typeof props.message.content === "string" ? (
				<div class="response-text">{props.message.content}</div>
			) : (
				<For each={props.message.content ?? []}>
					{(block) => {
						if (block.type === "text")
							return <div class="response-text">{block.text}</div>;
						if (block.type === "image") {
							if (
								!block.mimeType ||
								!imageMimeTypes.includes(block.mimeType) ||
								typeof block.data !== "string"
							)
								return <p>Image preview unavailable.</p>;
							return (
								<img
									class="transcript-image"
									loading="lazy"
									alt="Attachment"
									src={`data:${block.mimeType};base64,${block.data}`}
								/>
							);
						}
						if (block.type === "thinking")
							return (
								<details>
									<summary>Thinking</summary>
									<div class="response-text">{block.thinking}</div>
								</details>
							);
						if (block.type === "toolCall")
							return (
								<details open={props.partial}>
									<summary>{block.name ?? "Tool call"}</summary>
									<pre>{JSON.stringify(block.arguments, null, 2)}</pre>
								</details>
							);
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

export default function Transcript(props: {
	messages: Message[];
	partial?: Message;
	tools: Record<string, ToolActivity>;
}) {
	return (
		<>
			<section aria-label="Transcript">
				<For each={props.messages.filter((item) => item.role !== "system")}>
					{(item) => <TranscriptMessage message={item} />}
				</For>
				<Show when={props.partial}>
					{(item) => <TranscriptMessage message={item()} partial />}
				</Show>
			</section>
			<Show when={Object.keys(props.tools).length}>
				<section aria-label="Tool activity">
					<h3>Tool activity</h3>
					<For each={Object.values(props.tools)}>
						{(tool) => (
							<details>
								<summary>
									{tool.name} ({tool.status})
								</summary>
								<pre>
									{JSON.stringify(
										{ arguments: tool.args, output: tool.output },
										null,
										2,
									)}
								</pre>
							</details>
						)}
					</For>
				</section>
			</Show>
		</>
	);
}
