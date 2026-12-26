import { Show } from "solid-js";
import type { Message } from "../../../session-client";
import ActivityIcon from "./ActivityIcon";
import type { OpenImagePreview } from "./ImageViewer";
import styles from "./TranscriptActivity.module.css";
import TranscriptImage from "./TranscriptImage";

export function generatedImageId(result?: Message) {
	return result?.role === "toolResult" &&
		result.toolName === "home_pi_generate_image" &&
		!result.isError &&
		typeof result.details?.imageId === "string"
		? result.details.imageId
		: undefined;
}

function toolValue(value: unknown) {
	return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

export default function ToolCallBlock(props: {
	name: string;
	input?: unknown;
	output?: unknown;
	outputMessage?: string;
	error?: string;
	status?: "running" | "completed" | "failed";
	open?: boolean;
	result?: Message;
	imageUrl?: (id: string) => string;
	openPreview?: OpenImagePreview;
}) {
	const generatedImageUrl = () => {
		const id = generatedImageId(props.result);
		return id ? props.imageUrl?.(id) : undefined;
	};
	return (
		<div class={styles.toolCallBlock}>
			<details class={styles.activityDisclosure} open={props.open}>
				<summary class={styles.activityRow}>
					<ActivityIcon kind="wrench" />
					<code>
						{props.name}
						{props.status ? ` (${props.status})` : ""}
					</code>
					<ActivityIcon kind="chevron" />
				</summary>
				<div class={[styles.activityDetail, styles.toolCallValues]}>
					<figure class={styles.toolCallValue}>
						<figcaption>Input</figcaption>
						<Show
							when={props.input !== undefined}
							fallback={<p class="muted">No input available.</p>}
						>
							<pre>
								<code>{toolValue(props.input)}</code>
							</pre>
						</Show>
					</figure>
					<figure class={styles.toolCallValue}>
						<figcaption>Output</figcaption>
						<Show when={props.error}>
							{(error) => <p class="status error">{error()}</p>}
						</Show>
						<Show
							when={props.output !== undefined}
							fallback={
								<Show when={!props.error || props.outputMessage}>
									<p class="muted">
										{props.outputMessage ??
											(props.status === "running"
												? "Waiting for output…"
												: "No output available.")}
									</p>
								</Show>
							}
						>
							<pre>
								<code>{toolValue(props.output)}</code>
							</pre>
						</Show>
					</figure>
				</div>
			</details>
			<Show when={generatedImageUrl()}>
				{(url) => (
					<TranscriptImage
						url={url()}
						alt="Generated result"
						label="Open generated image"
						class={styles.toolCallImage}
						openPreview={props.openPreview}
					/>
				)}
			</Show>
		</div>
	);
}
