import { createEffect, onCleanup, Show } from "solid-js";
import { useAppContext } from "../../app-context";
import ChatTranscript from "./components/ChatTranscript";
import ConversationComposer from "./components/ConversationComposer";
import ConversationStatus, {
	type ConversationStatusKind,
} from "./components/ConversationStatus";
import ImageTranscript from "./components/ImageTranscript";
import ImageViewer from "./components/ImageViewer";
import SessionDiagnostics from "./components/SessionDiagnostics";
import SessionSidebar from "./components/SessionSidebar";

export default function ConversationPage() {
	const { profiles, conversation: state } = useAppContext();
	const connected = () => state.connection() === "connected";
	const missingImageTarget = () => {
		const target = profiles().find(
			({ id }) => id === state.profile(),
		)?.imageGenerationProfileId;
		return target && !profiles().some(({ id }) => id === target)
			? target
			: undefined;
	};
	let discovery: AbortController | undefined;
	onCleanup(() => discovery?.abort());
	createEffect(
		() =>
			connected() && profiles().some(({ id }) => id === state.profile())
				? state.profile()
				: undefined,
		(id) => {
			discovery?.abort();
			if (id) {
				discovery = new AbortController();
				void state.loadCapabilities(id, discovery.signal);
			}
		},
	);
	createEffect(
		() =>
			state.connection() === "connected" &&
			!state.working() &&
			!profiles().some((profile) => profile.id === state.profile())
				? profiles()[0]?.id
				: undefined,
		(fallback) => {
			if (fallback) queueMicrotask(() => void state.changeProfile(fallback));
		},
	);
	const statusKind = (): ConversationStatusKind => {
		if (state.connection() === "connecting") return "connecting";
		if (state.connection() === "disconnected") return "reconnecting";
		if (state.capabilities()?.status === "unavailable")
			return "modelUnavailable";
		if (state.capabilities()?.status === "ambiguous") return "modelAmbiguous";
		const operation = state.operationStatus();
		if (operation) return operation;
		if (
			!state.capabilities() &&
			!state.capabilityError() &&
			profiles().some(({ id }) => id === state.profile())
		)
			return "checkingModel";
		return "idle";
	};
	const current = () =>
		state.sessions().find((item) => item.sessionId === state.session());
	let content: HTMLDivElement | undefined;
	async function startDraft() {
		await state.startDraft();
		if (!state.session()) content?.querySelector("textarea")?.focus();
	}
	const starting = () =>
		!state.session() && (state.chatEnabled() || state.imageEnabled());
	return (
		<section class="page" aria-labelledby="conversation-title">
			<header class="page-heading">
				<h1 id="conversation-title">Conversation</h1>
				<ConversationStatus kind={statusKind()} />
			</header>
			<Show
				when={state.error() || state.capabilityError() || missingImageTarget()}
			>
				<div class="conversation-notices">
					<Show when={state.error()}>
						<p class="conversation-notice error" role="alert">
							{state.error()}
						</p>
					</Show>
					<Show when={state.capabilityError()}>
						<p class="conversation-notice error" role="alert">
							{state.capabilityError()}
						</p>
					</Show>
					<Show when={missingImageTarget()}>
						{(id) => (
							<p class="conversation-notice" role="status">
								Image generation profile {id()} is unavailable.
							</p>
						)}
					</Show>
				</div>
			</Show>
			<div class="split-layout">
				<SessionSidebar
					profiles={profiles()}
					profile={state.profile()}
					sessions={state.sessions()}
					selectedSession={state.session()}
					connected={connected()}
					working={state.working()}
					chatEnabled={state.chatEnabled()}
					imageEnabled={state.imageEnabled()}
					onChangeProfile={state.changeProfile}
					onStartDraft={startDraft}
					onOpen={state.open}
				/>
				<div class="panel session-content" ref={content}>
					<Show when={!starting()}>
						<header class="panel-heading">
							<div>
								<h2>{current()?.name || state.session() || "Session"}</h2>
								<p class="muted">
									{profiles().find(({ id }) => id === state.profile())?.name}
								</p>
							</div>
							<Show when={state.busy()}>
								<span class="tag session-running" role="status">
									{state.partial() ? "Streaming…" : "Running"}
								</span>
							</Show>
						</header>
					</Show>
					<Show when={state.session()}>
						{(sessionId) => (
							<ImageViewer>
								{(openPreview) => (
									<Show
										when={state.sessionKind() === "image-generation"}
										fallback={
											<ChatTranscript
												messages={state.messages()}
												partial={state.partial()}
												tools={state.tools()}
												openPreview={openPreview}
												imageUrl={(id) =>
													`api/profiles/${encodeURIComponent(state.profile())}/sessions/${encodeURIComponent(sessionId())}/images/${encodeURIComponent(id)}`
												}
											/>
										}
									>
										<ImageTranscript
											messages={state.messages()}
											openPreview={openPreview}
										/>
									</Show>
								)}
							</ImageViewer>
						)}
					</Show>
					<ConversationComposer
						session={state.session()}
						readOnly={state.readOnly()}
						chatEnabled={state.chatEnabled()}
						imageEnabled={state.imageEnabled()}
						imageInput={state.imageInput()}
						connected={connected()}
						working={state.working()}
						busy={state.busy()}
						value={state.draft()}
						images={state.images()}
						onInput={state.setDraft}
						onAddImages={state.addImages}
						onRemoveImage={state.removeImage}
						onGenerate={state.generateImage}
						onSend={state.send}
						onStop={state.abort}
						onDelete={state.remove}
					/>
					<Show when={state.session()}>
						<SessionDiagnostics
							messages={state.messages()}
							events={state.events()}
						/>
					</Show>
				</div>
			</div>
		</section>
	);
}
