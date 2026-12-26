import { type ParentProps, Show } from "solid-js";
import styles from "./ConversationComposer.module.css";
import ImageAttachments from "./ImageAttachments";
import PromptInput from "./PromptInput";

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
			class={styles.composer}
			onSubmit={(event) => {
				event.preventDefault();
				props.onSend();
			}}
		>
			<PromptInput
				id="prompt"
				label="Message"
				placeholder="Write a message…"
				value={props.value}
				onInput={props.onInput}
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
					disabled={
						props.busy ||
						props.working ||
						!props.connected ||
						!props.value.trim()
					}
				>
					Send message
				</button>
			</ImageAttachments>
		</form>
	);
}
