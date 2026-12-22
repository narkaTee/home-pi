import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import type { Profile } from "../api";
import type { createConversationState } from "../conversation-state";
import { imageMimeTypes, type Message } from "../session-client";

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

function TranscriptMessage(props: { message: Message; partial?: boolean }) {
	return (
		<article class="chat-message">
			<h3>
				{props.message.role === "toolResult"
					? (props.message.toolName ?? "Tool result")
					: props.message.role}
			</h3>
			{typeof props.message.content === "string" ? (
				<div class="response-text">{props.message.content}</div>
			) : (
				<For each={props.message.content ?? []}>
					{(block) => {
						if (block.type === "text")
							return <div class="response-text">{block.text}</div>;
						if (block.type === "image") {
							if (
								!block.mimeType ||
								!imageMimeTypes.includes(block.mimeType) ||
								typeof block.data !== "string"
							)
								return <p>Image preview unavailable.</p>;
							return (
								<img
									class="transcript-image"
									loading="lazy"
									alt="Attachment"
									src={`data:${block.mimeType};base64,${block.data}`}
								/>
							);
						}
						if (block.type === "thinking")
							return (
								<details>
									<summary>Thinking</summary>
									<div class="response-text">{block.thinking}</div>
								</details>
							);
						if (block.type === "toolCall")
							return (
								<details open={props.partial}>
									<summary>{block.name ?? "Tool call"}</summary>
									<pre>{JSON.stringify(block.arguments, null, 2)}</pre>
								</details>
							);
						return (
							<details>
								<summary>{block.type}</summary>
								<pre>{JSON.stringify(block, null, 2)}</pre>
							</details>
						);
					}}
				</For>
			)}
			<Show when={props.message.errorMessage}>
				<p class="status error">{props.message.errorMessage}</p>
			</Show>
		</article>
	);
}

export default function Conversation(props: {
	profiles: Profile[];
	state: ReturnType<typeof createConversationState>;
}) {
	const state = props.state;
	let imagePicker: HTMLInputElement | undefined;
	const [diagnosticsOpen, setDiagnosticsOpen] = createSignal(false);
	createEffect(
		() =>
			state.connection() === "connected" &&
			!state.working() &&
			!props.profiles.some((profile) => profile.id === state.profile())
				? props.profiles[0]?.id
				: undefined,
		(fallback) => {
			if (fallback) queueMicrotask(() => void state.changeProfile(fallback));
		},
	);
	return (
		<section class="card" aria-labelledby="conversation-title">
			<div class="card-header">
				<h2 id="conversation-title">Conversation</h2>
			</div>
			<div class="card-content settings-layout">
				<aside aria-label="Sessions">
					<label for="prompt-profile">Profile</label>
					<select
						id="prompt-profile"
						value={state.profile()}
						disabled={state.connection() !== "connected" || state.working()}
						onChange={(event) =>
							void state.changeProfile(event.currentTarget.value)
						}
					>
						<For each={props.profiles}>
							{(profile) => <option value={profile.id}>{profile.name}</option>}
						</For>
					</select>
					<div class="list-heading">
						<h3>Sessions</h3>
						<button
							type="button"
							class="secondary"
							disabled={state.connection() !== "connected" || state.working()}
							onClick={state.create}
						>
							New session
						</button>
					</div>
					<ul class="profile-list">
						<For each={state.sessions()} fallback={<li>No sessions</li>}>
							{(item) => (
								<li>
									<button
										type="button"
										class="profile-item"
										aria-current={
											state.session() === item.sessionId ? "true" : undefined
										}
										disabled={
											state.connection() !== "connected" || state.working()
										}
										onClick={() => void state.open(item.sessionId)}
									>
										{item.name || item.sessionId}
										{item.busy ? " (running)" : ""}
									</button>
								</li>
							)}
						</For>
					</ul>
				</aside>
				<div class="session-content">
					<p class="status" role="status">
						{state.connection() === "connecting"
							? "Connecting to Pi…"
							: state.connection() === "disconnected"
								? "Disconnected. Reconnecting…"
								: state.status()}
					</p>
					<Show when={state.error()}>
						<p class="status error" role="alert">
							{state.error()}
						</p>
					</Show>
					<Show
						when={state.session()}
						fallback={
							<p>Select or create a session to start a conversation.</p>
						}
					>
						<section aria-label="Transcript">
							<For
								each={state.messages().filter((item) => item.role !== "system")}
							>
								{(item) => <TranscriptMessage message={item} />}
							</For>
							<Show when={state.partial()}>
								{(item) => <TranscriptMessage message={item()} partial />}
							</Show>
						</section>
						<Show when={Object.keys(state.tools()).length}>
							<section aria-label="Tool activity">
								<h3>Tool activity</h3>
								<For each={Object.values(state.tools())}>
									{(tool) => (
										<details>
											<summary>
												{tool.name} ({tool.status})
											</summary>
											<pre>
												{JSON.stringify(
													{ arguments: tool.args, output: tool.output },
													null,
													2,
												)}
											</pre>
										</details>
									)}
								</For>
							</section>
						</Show>
						<form
							onSubmit={(event) => {
								event.preventDefault();
								void state.send();
							}}
						>
							<label for="prompt">Prompt</label>
							<textarea
								id="prompt"
								rows={4}
								placeholder="Ask a question"
								required
								value={state.draft()}
								onInput={(event) => state.setDraft(event.currentTarget.value)}
							/>
							<Show when={state.images().length}>
								<ul class="attachment-previews" aria-label="Attached images">
									<For each={state.images()}>
										{(file, index) => (
											<AttachmentPreview
												file={file}
												disabled={state.working()}
												remove={() => state.removeImage(index())}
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
									state.addImages(Array.from(currentTarget.files ?? []));
									currentTarget.value = "";
								}}
							/>
							<div class="actions">
								<button
									type="button"
									class="secondary attach-images"
									aria-label="Attach images"
									title="Attach images"
									disabled={
										state.working() || state.connection() !== "connected"
									}
									onClick={() => imagePicker?.click()}
								>
									+
								</button>
								<button
									type="button"
									class="secondary"
									disabled={
										state.busy() ||
										state.working() ||
										state.connection() !== "connected"
									}
									onClick={state.remove}
								>
									Delete session
								</button>
								<Show when={state.busy()}>
									<button
										type="button"
										disabled={state.connection() !== "connected"}
										onClick={state.abort}
									>
										Stop
									</button>
								</Show>
								<button
									type="submit"
									disabled={
										state.busy() ||
										state.working() ||
										state.connection() !== "connected"
									}
								>
									Send
								</button>
							</div>
						</form>
						<details
							class="diagnostics"
							onToggle={(event) => setDiagnosticsOpen(event.currentTarget.open)}
						>
							<summary>Session diagnostics</summary>
							<p>
								Raw messages and recent events may contain sensitive
								information.
							</p>
							<Show when={diagnosticsOpen()}>
								<pre>
									{JSON.stringify(
										{ messages: state.messages(), events: state.events() },
										null,
										2,
									)}
								</pre>
							</Show>
						</details>
					</Show>
				</div>
			</div>
		</section>
	);
}
