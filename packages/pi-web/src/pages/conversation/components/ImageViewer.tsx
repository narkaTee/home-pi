import { createSignal, type Element, Show } from "solid-js";
import styles from "./ImageViewer.module.css";

export type ImagePreview = { url: string; alt: string; filename?: string };
export type OpenImagePreview = (
	event: MouseEvent & { currentTarget: HTMLAnchorElement },
	image: ImagePreview,
) => void;

export default function ImageViewer(props: {
	children: (openPreview: OpenImagePreview) => Element;
}) {
	const [preview, setPreview] = createSignal<ImagePreview>();
	let dialog!: HTMLDialogElement;
	let trigger: HTMLAnchorElement | undefined;
	const openPreview: OpenImagePreview = (event, image) => {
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
			{props.children(openPreview)}
			<dialog
				class={styles.imageViewer}
				aria-label="Image preview"
				ref={dialog}
				onClose={() => {
					setPreview(undefined);
					if (trigger?.isConnected) trigger.focus();
					trigger = undefined;
				}}
			>
				<div class="actions">
					<Show when={preview()}>
						{(image) => (
							<a
								class="button-link"
								href={image().url}
								download={image().filename ?? true}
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
