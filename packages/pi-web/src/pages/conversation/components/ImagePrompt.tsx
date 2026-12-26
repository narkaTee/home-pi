import styles from "./ConversationComposer.module.css";
import ImageAttachments from "./ImageAttachments";
import PromptInput from "./PromptInput";

export default function ImagePrompt(props: {
	value: string;
	images: File[];
	imageInput: boolean;
	connected: boolean;
	working: boolean;
	onInput: (value: string) => void;
	onAddImages: (files: File[]) => void;
	onRemoveImage: (index: number) => void;
	onGenerate: () => void;
}) {
	return (
		<form
			class={styles.composer}
			onSubmit={(event) => {
				event.preventDefault();
				props.onGenerate();
			}}
		>
			<PromptInput
				id="image-prompt"
				label="Image prompt"
				placeholder="Describe the image you want to generate…"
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
				<button
					type="submit"
					disabled={props.working || !props.connected || !props.value.trim()}
				>
					Generate image
				</button>
			</ImageAttachments>
		</form>
	);
}
