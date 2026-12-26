import { For, onCleanup, type ParentProps, Show } from "solid-js";
import { imageMimeTypes } from "../../../session-client";
import styles from "./ImageAttachments.module.css";

function AttachmentPreview(props: {
	file: File;
	disabled: boolean;
	remove: () => void;
}) {
	const url = URL.createObjectURL(props.file);
	onCleanup(() => URL.revokeObjectURL(url));
	return (
		<li class={styles.attachmentPreview}>
			<img src={url} alt={props.file.name} title={props.file.name} />
			<button
				type="button"
				aria-label={`Remove ${props.file.name}`}
				disabled={props.disabled}
				onClick={props.remove}
			>
				×
			</button>
		</li>
	);
}

export default function ImageAttachments(
	props: ParentProps<{
		enabled: boolean;
		images: File[];
		connected: boolean;
		working: boolean;
		onAdd: (files: File[]) => void;
		onRemove: (index: number) => void;
	}>,
) {
	let picker: HTMLInputElement | undefined;
	return (
		<>
			<Show when={props.enabled}>
				<Show when={props.images.length}>
					<ul class={styles.attachmentPreviews} aria-label="Attached images">
						<For each={props.images}>
							{(file, index) => (
								<AttachmentPreview
									file={file}
									disabled={props.working}
									remove={() => props.onRemove(index())}
								/>
							)}
						</For>
					</ul>
				</Show>
				<input
					ref={picker}
					type="file"
					aria-label="Choose images"
					accept={imageMimeTypes.join(",")}
					multiple
					hidden
					onChange={({ currentTarget }) => {
						props.onAdd(Array.from(currentTarget.files ?? []));
						currentTarget.value = "";
					}}
				/>
			</Show>
			<div class="actions">
				<Show when={props.enabled}>
					<button
						type="button"
						class={["secondary", styles.attachImages]}
						aria-label="Attach images"
						title="Attach images"
						disabled={props.working || !props.connected}
						onClick={() => picker?.click()}
					>
						+
					</button>
				</Show>
				{props.children}
			</div>
		</>
	);
}
