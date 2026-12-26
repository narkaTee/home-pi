import { Show } from "solid-js";
import ComposerStart from "./ComposerStart";
import styles from "./ConversationComposer.module.css";
import ImagePrompt from "./ImagePrompt";
import Prompt from "./Prompt";

export default function ConversationComposer(props: {
	session?: string;
	readOnly: boolean;
	submitting?: boolean;
	chatEnabled: boolean;
	imageEnabled: boolean;
	imageInput: boolean;
	connected: boolean;
	working: boolean;
	busy: boolean;
	value: string;
	images: File[];
	onInput: (value: string) => void;
	onAddImages: (files: File[]) => void;
	onRemoveImage: (index: number) => void;
	onGenerate: () => void;
	onSend: () => void;
	onStop: () => void;
	onDelete: () => void;
}) {
	const DeleteSessionButton = () => (
		<button
			type="button"
			class="danger"
			disabled={props.busy || props.working || !props.connected}
			onClick={props.onDelete}
		>
			Delete session
		</button>
	);
	const starting = () =>
		!props.session &&
		!props.submitting &&
		(props.chatEnabled || props.imageEnabled);
	return (
		<>
			<Show when={starting()}>
				<ComposerStart image={props.imageEnabled} />
			</Show>
			<Show when={starting() && props.imageEnabled}>
				<ImagePrompt
					value={props.value}
					images={props.images}
					imageInput={props.imageInput}
					connected={props.connected}
					working={props.working}
					onInput={props.onInput}
					onAddImages={props.onAddImages}
					onRemoveImage={props.onRemoveImage}
					onGenerate={props.onGenerate}
				/>
			</Show>
			<Show
				when={
					!props.readOnly &&
					props.chatEnabled &&
					(Boolean(props.session) || (starting() && !props.imageEnabled))
				}
			>
				<Prompt
					value={props.value}
					images={props.images}
					imageInput={props.imageInput}
					connected={props.connected}
					working={props.working}
					busy={props.busy}
					onInput={props.onInput}
					onAddImages={props.onAddImages}
					onRemoveImage={props.onRemoveImage}
					onSend={props.onSend}
					onStop={props.onStop}
				>
					<Show when={props.session}>
						<DeleteSessionButton />
					</Show>
				</Prompt>
			</Show>
			<Show when={props.readOnly}>
				<div class={styles.historyNote}>
					<span class="tag">Read only</span>
					<p>Image task history is view only.</p>
				</div>
			</Show>
			<Show when={props.session && (props.readOnly || !props.chatEnabled)}>
				<div class="panel-actions actions">
					<DeleteSessionButton />
				</div>
			</Show>
		</>
	);
}
