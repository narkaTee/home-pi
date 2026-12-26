import { Show } from "solid-js";
import { type Block, imageMimeTypes } from "../../../session-client";
import type { ImagePreview, OpenImagePreview } from "./ImageViewer";
import styles from "./TranscriptImage.module.css";

type ImageLinkProps = {
	alt: string;
	label: string;
	class?: string;
	openPreview?: OpenImagePreview;
};

export default function TranscriptImage(props: ImageLinkProps & ImagePreview) {
	return (
		<a
			class={[styles.imageTrigger, props.class]}
			href={props.url}
			download={props.filename}
			target={props.filename ? undefined : "_blank"}
			rel={props.filename ? undefined : "noreferrer"}
			aria-label={props.label}
			onClick={(event) =>
				props.openPreview?.(event, {
					url: props.url,
					alt: props.alt,
					...(props.filename ? { filename: props.filename } : {}),
				})
			}
		>
			<img
				class={styles.transcriptImage}
				loading="lazy"
				src={props.url}
				alt={props.alt}
			/>
		</a>
	);
}

export function TranscriptImageBlock(
	props: ImageLinkProps & { block: Block; filename: string },
) {
	const url = () => {
		const { mimeType, data } = props.block;
		return mimeType &&
			imageMimeTypes.includes(mimeType) &&
			typeof data === "string"
			? `data:${mimeType};base64,${data}`
			: undefined;
	};
	return (
		<Show when={url()} fallback={<p>Image preview unavailable.</p>}>
			{(src) => (
				<TranscriptImage
					url={src()}
					alt={props.alt}
					label={props.label}
					class={props.class}
					filename={props.filename}
					openPreview={props.openPreview}
				/>
			)}
		</Show>
	);
}
