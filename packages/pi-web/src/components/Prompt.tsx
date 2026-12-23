import { For, onCleanup, type ParentProps, Show } from "solid-js";
import { imageMimeTypes } from "../session-client";

function AttachmentPreview(props: {
	file: File;
	disabled: boolean;
	remove: () => void;
}) {
	const url = URL.createObjectURL(props.file);
	onCleanup(() => URL.revokeObjectURL(url));
	return (
		<li class="attachment-preview">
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

export default function Prompt(
	props: ParentProps<{
		value: string;
		images: File[];
		connected: boolean;
		working: boolean;
		busy: boolean;
		onInput: (value: string) => void;
		onAddImages: (files: File[]) => void;
		onRemoveImage: (index: number) => void;
		onSend: () => void;
		onStop: () => void;
	}>,
) {
	let imagePicker: HTMLInputElement | undefined;
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				props.onSend();
			}}
		>
			<label for="prompt">Prompt</label>
			<textarea
				id="prompt"
				rows={4}
				placeholder="Ask a question"
				required
				value={props.value}
				onInput={(event) => props.onInput(event.currentTarget.value)}
			/>
			<Show when={props.images.length}>
				<ul class="attachment-previews" aria-label="Attached images">
					<For each={props.images}>
						{(file, index) => (
							<AttachmentPreview
								file={file}
								disabled={props.working}
								remove={() => props.onRemoveImage(index())}
							/>
						)}
					</For>
				</ul>
			</Show>
			<input
				ref={imagePicker}
				type="file"
				aria-label="Choose images"
				accept={imageMimeTypes.join(",")}
				multiple
				hidden
				onChange={({ currentTarget }) => {
					props.onAddImages(Array.from(currentTarget.files ?? []));
					currentTarget.value = "";
				}}
			/>
			<div class="actions">
				<button
					type="button"
					class="secondary attach-images"
					aria-label="Attach images"
					title="Attach images"
					disabled={props.working || !props.connected}
					onClick={() => imagePicker?.click()}
				>
					+
				</button>
				{props.children}
				<Show when={props.busy}>
					<button
						type="button"
						disabled={!props.connected}
						onClick={() => props.onStop()}
					>
						Stop
					</button>
				</Show>
				<button
					type="submit"
					disabled={props.busy || props.working || !props.connected}
				>
					Send
				</button>
			</div>
		</form>
	);
}
