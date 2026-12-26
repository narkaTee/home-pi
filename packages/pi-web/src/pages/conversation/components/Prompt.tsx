import { type ParentProps, Show } from "solid-js";
import ImageAttachments from "./ImageAttachments";

export default function Prompt(
	props: ParentProps<{
		value: string;
		images: File[];
		imageInput: boolean;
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
	return (
		<form
			class="composer"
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
			<ImageAttachments
				enabled={props.imageInput}
				images={props.images}
				connected={props.connected}
				working={props.working}
				onAdd={props.onAddImages}
				onRemove={props.onRemoveImage}
			>
				{props.children}
				<Show when={props.busy}>
					<button
						class="danger"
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
			</ImageAttachments>
		</form>
	);
}
