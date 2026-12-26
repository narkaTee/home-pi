import { For } from "solid-js";
import type { Message } from "../../../session-client";
import styles from "./ImageTranscript.module.css";
import type { OpenImagePreview } from "./ImageViewer";
import transcript from "./Transcript.module.css";
import { TranscriptImageBlock } from "./TranscriptImage";

const sections = [
	{
		role: "user",
		title: "Prompt",
		alt: "Reference image",
		filename: "reference-image",
		empty: "No prompt saved.",
	},
	{
		role: "Image result",
		title: "Result",
		alt: "Generated result",
		filename: "generated-image",
		empty: "No result saved.",
	},
] as const;

export default function ImageTranscript(props: {
	messages: Message[];
	generating?: boolean;
	openPreview?: OpenImagePreview;
}) {
	return (
		<section class={transcript.transcript} aria-label="Image task transcript">
			<For each={sections}>
				{(section) => (
					<section
						class={styles.imageTranscriptSection}
						aria-label={section.title}
					>
						<h3
							class={section.role === "user" ? styles.promptHeading : undefined}
							data-image-prompt-heading={
								section.role === "user" ? "" : undefined
							}
							tabindex={section.role === "user" ? -1 : undefined}
						>
							{section.title}
						</h3>
						<For
							each={props.messages.filter(({ role }) => role === section.role)}
							fallback={
								section.role === "Image result" && props.generating ? (
									<p class="muted" role="status">
										Generating image…
									</p>
								) : (
									<p class="muted">{section.empty}</p>
								)
							}
						>
							{(message) =>
								typeof message.content === "string" ? (
									<p class={transcript.responseText}>{message.content}</p>
								) : (
									<For each={message.content}>
										{(block) =>
											block.type === "image" ? (
												<TranscriptImageBlock
													block={block}
													alt={section.alt}
													label={`Open ${section.alt.toLowerCase()}`}
													filename={section.filename}
													openPreview={props.openPreview}
												/>
											) : block.type === "text" ? (
												<p class={transcript.responseText}>{block.text}</p>
											) : null
										}
									</For>
								)
							}
						</For>
					</section>
				)}
			</For>
		</section>
	);
}
