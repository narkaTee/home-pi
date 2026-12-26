import ImageAttachments from "./ImageAttachments";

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
			class="composer"
			onSubmit={(event) => {
				event.preventDefault();
				props.onGenerate();
			}}
		>
			<label for="image-prompt">Image prompt</label>
			<textarea
				id="image-prompt"
				rows={4}
				placeholder="Describe the image you want to generate…"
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
