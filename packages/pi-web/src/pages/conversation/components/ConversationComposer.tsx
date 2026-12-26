import { Show } from "solid-js";
import ImagePrompt from "./ImagePrompt";
import Prompt from "./Prompt";

export default function ConversationComposer(props: {
	session?: string;
	readOnly: boolean;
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
	onNewImage: () => void;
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
	return (
		<Show
			when={props.session}
			fallback={
				<Show
					when={props.imageEnabled}
					fallback={
						<Show when={props.chatEnabled}>
							<div class="conversation-empty">
								<h3>Start a conversation</h3>
								<p class="muted">
									Select or create a session to start a conversation.
								</p>
							</div>
						</Show>
					}
				>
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
			}
		>
			<Show
				when={!props.readOnly && props.chatEnabled}
				fallback={
					<>
						<Show when={props.readOnly}>
							<div class="history-note">
								<span class="tag">Read only</span>
								<p>Image task history is view only.</p>
							</div>
						</Show>
						<div class="panel-actions actions">
							<Show when={props.readOnly && props.imageEnabled}>
								<button
									type="button"
									class="secondary"
									disabled={!props.connected || props.working || props.busy}
									onClick={props.onNewImage}
								>
									Back to image prompt
								</button>
							</Show>
							<DeleteSessionButton />
						</div>
					</>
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
					<DeleteSessionButton />
				</Prompt>
			</Show>
		</Show>
	);
}
