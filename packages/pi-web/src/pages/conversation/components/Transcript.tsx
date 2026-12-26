import { createSignal, For, Show } from "solid-js";
import { imageMimeTypes, type Message } from "../../../session-client";
import type { ToolActivity } from "../conversation-state";

type Preview = { url: string; alt: string };
type OpenPreview = (
	event: MouseEvent & { currentTarget: HTMLAnchorElement },
	image: Preview,
) => void;

function TranscriptMessage(props: {
	message: Message;
	partial?: boolean;
	imageUrl?: (id: string) => string;
	openPreview: OpenPreview;
}) {
	const generated = () =>
		props.message.role === "toolResult" &&
		props.message.toolName === "home_pi_generate_image" &&
		!props.message.isError &&
		typeof props.message.details?.imageId === "string" &&
		props.imageUrl?.(props.message.details.imageId);
	return (
		<article class="chat-message">
			<h3>
				{props.message.role === "toolResult"
					? generated()
						? "Generated image"
						: (props.message.toolName ?? "Tool result")
					: props.message.role}
			</h3>
			<Show
				when={generated()}
				fallback={
					typeof props.message.content === "string" ? (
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
										<a
											class="image-trigger"
											href={`data:${block.mimeType};base64,${block.data}`}
											download="attachment"
											aria-label="Open attached image"
											onClick={(event) =>
												props.openPreview(event, {
													url: event.currentTarget.href,
													alt: "Attachment",
												})
											}
										>
											<img
												class="transcript-image"
												loading="lazy"
												alt="Attachment"
												src={`data:${block.mimeType};base64,${block.data}`}
											/>
										</a>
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
					)
				}
			>
				{(url) => (
					<a
						href={url()}
						target="_blank"
						rel="noreferrer"
						aria-label="Open generated image"
						class="image-trigger"
						onClick={(event) =>
							props.openPreview(event, { url: url(), alt: "Generated result" })
						}
					>
						<img
							class="transcript-image"
							loading="lazy"
							src={url()}
							alt="Generated result"
						/>
					</a>
				)}
			</Show>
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
	imageUrl?: (id: string) => string;
}) {
	const [preview, setPreview] = createSignal<Preview>();
	let dialog!: HTMLDialogElement;
	let trigger: HTMLAnchorElement | undefined;
	const openPreview: OpenPreview = (event, image) => {
		if (
			typeof dialog.showModal !== "function" ||
			event.metaKey ||
			event.ctrlKey ||
			event.shiftKey ||
			event.altKey
		)
			return;
		event.preventDefault();
		trigger = event.currentTarget;
		setPreview(image);
		dialog.showModal();
	};
	return (
		<>
			<section class="transcript" aria-label="Transcript">
				<For each={props.messages.filter((item) => item.role !== "system")}>
					{(item) => (
						<TranscriptMessage
							message={item}
							imageUrl={props.imageUrl}
							openPreview={openPreview}
						/>
					)}
				</For>
				<Show when={props.partial}>
					{(item) => (
						<TranscriptMessage
							message={item()}
							partial
							openPreview={openPreview}
						/>
					)}
				</Show>
			</section>
			<Show when={Object.keys(props.tools).length}>
				<section class="tool-activity" aria-label="Tool activity">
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
			<dialog
				class="image-viewer"
				aria-label="Image preview"
				ref={dialog}
				onClose={() => {
					setPreview(undefined);
					if (trigger?.isConnected) trigger.focus();
					trigger = undefined;
				}}
			>
				<div class="viewer-actions actions">
					<Show when={preview()}>
						{(image) => (
							<a
								class="button-link"
								href={image().url}
								download={image().alt === "Attachment" ? "attachment" : true}
							>
								Download image
							</a>
						)}
					</Show>
					<button
						type="button"
						class="secondary"
						onClick={() => dialog.close()}
					>
						Close preview
					</button>
				</div>
				<Show when={preview()}>
					{(image) => <img src={image().url} alt={image().alt} />}
				</Show>
			</dialog>
		</>
	);
}
