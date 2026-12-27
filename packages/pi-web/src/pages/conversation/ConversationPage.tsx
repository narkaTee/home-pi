import { createEffect, createMemo, onCleanup, Show } from "solid-js";
import { useAppContext } from "../../app-context";
import styles from "./ConversationPage.module.css";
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
	const discoveryProfile = createMemo(() => {
		const id = state.profile();
		return connected() && profiles().some((profile) => profile.id === id)
			? id
			: undefined;
	});
	let discovery: AbortController | undefined;
	onCleanup(() => discovery?.abort());
	createEffect(discoveryProfile, (id) => {
		discovery?.abort();
		if (id) {
			discovery = new AbortController();
			void state.loadCapabilities(id, discovery.signal);
		}
	});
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
		!state.session() &&
		!state.pendingSubmission() &&
		(state.chatEnabled() || state.imageEnabled());
	const pendingMessage = () => state.pendingSubmission()?.message;
	const waitingForSessionId = () =>
		!state.session() && Boolean(state.pendingSubmission());
	const sessionTitle = () => current()?.name || state.session() || "Session";
	const transcriptMessages = () => {
		const pending = pendingMessage();
		return pending && !state.readOnly()
			? [...state.messages(), pending]
			: state.messages();
	};
	const imageTranscript = () =>
		state.sessionKind() === "image-generation" ||
		state.pendingSubmission()?.kind === "image-generation";
	const submittingChat = () => state.pendingSubmission()?.kind === "chat";
	const sessionImageUrl = (id: string) =>
		`api/profiles/${encodeURIComponent(state.profile())}/sessions/${encodeURIComponent(state.session() ?? "")}/images/${encodeURIComponent(id)}`;
	createEffect(
		() => state.pendingSubmission()?.kind,
		(kind) => {
			if (!kind) return;
			const target =
				kind === "image-generation"
					? "[data-image-prompt-heading]"
					: "[data-chat-transcript]";
			content?.querySelector<HTMLElement>(target)?.focus();
		},
	);
	createEffect(
		() => {
			if (starting() && state.imageEnabled()) return "image-prompt";
			if (
				state.chatEnabled() &&
				!imageTranscript() &&
				(state.session() || starting())
			)
				return "prompt";
		},
		(id) => {
			if (!id) return;
			const active = document.activeElement;
			if (
				active === document.body ||
				active === content?.querySelector("[data-chat-transcript]") ||
				active?.matches('a[href="#/"][aria-current="page"]')
			) {
				content
					?.querySelector<HTMLTextAreaElement>(`#${id}`)
					?.focus({ preventScroll: true });
			}
		},
	);
	return (
		<section aria-labelledby="conversation-title">
			<header class="page-heading">
				<h1 id="conversation-title">Conversation</h1>
				<ConversationStatus kind={statusKind()} />
			</header>
			<Show
				when={state.error() || state.capabilityError() || missingImageTarget()}
			>
				<div class={styles.conversationNotices}>
					<Show when={state.error()}>
						<p
							class={[styles.conversationNotice, "error"]}
							data-tone="error"
							role="alert"
						>
							{state.error()}
						</p>
					</Show>
					<Show when={state.capabilityError()}>
						<p class={[styles.conversationNotice, "error"]} role="alert">
							{state.capabilityError()}
						</p>
					</Show>
					<Show when={missingImageTarget()}>
						{(id) => (
							<p class={styles.conversationNotice} role="status">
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
				<div class="panel" ref={content}>
					<Show when={!starting()}>
						<header class="panel-heading">
							<div>
								<h2
									class={{
										[styles.sessionTitlePlaceholder]: waitingForSessionId(),
									}}
								>
									<Show when={waitingForSessionId()} fallback={sessionTitle()}>
										<span class="visually-hidden">Waiting for session ID…</span>
									</Show>
								</h2>
								<p class="muted">
									{profiles().find(({ id }) => id === state.profile())?.name}
								</p>
							</div>
							<Show when={state.busy() || submittingChat()}>
								<span class={["tag", styles.sessionRunning]} role="status">
									{state.busy()
										? state.partial()
											? "Streaming…"
											: "Running"
										: "Starting conversation…"}
								</span>
							</Show>
						</header>
					</Show>
					<Show when={state.session() || state.pendingSubmission()}>
						<ImageViewer>
							{(openPreview) => (
								<Show
									when={imageTranscript()}
									fallback={
										<ChatTranscript
											messages={transcriptMessages()}
											partial={state.partial()}
											tools={state.tools()}
											openPreview={openPreview}
											imageUrl={state.session() ? sessionImageUrl : undefined}
										/>
									}
								>
									<ImageTranscript
										messages={transcriptMessages()}
										generating={
											state.pendingSubmission()?.kind === "image-generation"
										}
										openPreview={openPreview}
									/>
								</Show>
							)}
						</ImageViewer>
					</Show>
					<ConversationComposer
						session={state.session()}
						readOnly={imageTranscript()}
						submitting={Boolean(state.pendingSubmission())}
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
