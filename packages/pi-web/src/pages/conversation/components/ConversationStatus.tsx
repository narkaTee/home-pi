import { For } from "solid-js";
import type { ConversationOperationStatus } from "../conversation-state";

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

export default function ConversationStatus(props: {
	kind: ConversationStatusKind;
}) {
	const tone = () =>
		props.kind === "idle"
			? "idle"
			: props.kind === "modelUnavailable" || props.kind === "modelAmbiguous"
				? "warning"
				: "info";
	return (
		<div class="conversation-status">
			<p role="status" aria-atomic="true" data-tone={tone()}>
				{statusCopy[props.kind]}
			</p>
			<div class="conversation-status-sizer" aria-hidden="true">
				<For each={reservedStatuses}>{(copy) => <span>{copy}</span>}</For>
			</div>
		</div>
	);
}
