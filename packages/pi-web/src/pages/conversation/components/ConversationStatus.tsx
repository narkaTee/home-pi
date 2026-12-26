import {
	createEffect,
	createSignal,
	For,
	onCleanup,
	Show,
	untrack,
} from "solid-js";
import type { ConversationOperationStatus } from "../conversation-state";
import styles from "./ConversationStatus.module.css";

export type ConversationStatusKind =
	| ConversationOperationStatus
	| "idle"
	| "connecting"
	| "reconnecting"
	| "checkingModel"
	| "modelUnavailable"
	| "modelAmbiguous";

const statusCopy: Record<ConversationStatusKind, string> = {
	idle: "Start a session or pick up an earlier conversation.",
	connecting: "Connecting to Pi…",
	reconnecting: "Disconnected. Reconnecting…",
	checkingModel: "Checking profile capabilities…",
	modelUnavailable:
		"Profile model unavailable. Select another profile or check Settings.",
	modelAmbiguous:
		"The configured model matches both chat and image generation.",
	turnInProgress: "Turn in progress",
	turnStopped: "Turn stopped",
	retrying: "Pi is retrying…",
	compacting: "Compacting history…",
	generatingImage: "Generating image…",
};
const reservedStatuses = Object.values(statusCopy);
const transientDelay = 140;
const minimumVisibleTime = 500;

function warning(kind: ConversationStatusKind) {
	return kind === "modelUnavailable" || kind === "modelAmbiguous";
}

function immediate(kind: ConversationStatusKind) {
	return kind === "checkingModel" || warning(kind);
}

function transient(kind: ConversationStatusKind) {
	return kind !== "idle" && kind !== "turnStopped" && !immediate(kind);
}

export default function ConversationStatus(props: {
	kind: ConversationStatusKind;
}) {
	const kind = untrack(() => props.kind);
	const initial = transient(kind) ? "idle" : kind;
	const [visible, setVisible] = createSignal<ConversationStatusKind>(initial);
	let current: ConversationStatusKind = initial;
	let shownAt = Date.now();
	let timer: ReturnType<typeof setTimeout> | undefined;

	createEffect(
		() => props.kind,
		(next) => {
			clearTimeout(timer);
			if (next === current) return;
			const show = () => {
				current = next;
				shownAt = Date.now();
				setVisible(next);
			};
			if (immediate(next)) {
				show();
				return;
			}
			const remaining =
				current === "idle" ? 0 : minimumVisibleTime - (Date.now() - shownAt);
			const delay = Math.max(remaining, transient(next) ? transientDelay : 0);
			if (delay > 0) timer = setTimeout(show, delay);
			else show();
		},
	);
	onCleanup(() => clearTimeout(timer));

	const tone = () =>
		visible() === "idle" ? "idle" : warning(visible()) ? "warning" : "info";
	return (
		<div class={styles.conversationStatus}>
			<p role="status" aria-atomic="true" data-tone={tone()}>
				<Show when={visible()} keyed>
					{(kind) => (
						<span class={styles.conversationStatusCopy}>
							{statusCopy[kind]}
						</span>
					)}
				</Show>
			</p>
			<div class={styles.conversationStatusSizer} aria-hidden="true">
				<For each={reservedStatuses}>{(copy) => <span>{copy}</span>}</For>
			</div>
		</div>
	);
}
