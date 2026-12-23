import { createSignal, Show } from "solid-js";
import type { Message, SessionEvent } from "../../../session-client";

export default function SessionDiagnostics(props: {
	messages: Message[];
	events: SessionEvent[];
}) {
	const [diagnosticsOpen, setDiagnosticsOpen] = createSignal(false);
	return (
		<details
			class="diagnostics"
			onToggle={(event) => setDiagnosticsOpen(event.currentTarget.open)}
		>
			<summary>Session diagnostics</summary>
			<p>Raw messages and recent events may contain sensitive information.</p>
			<Show when={diagnosticsOpen()}>
				<pre>
					{JSON.stringify(
						{ messages: props.messages, events: props.events },
						null,
						2,
					)}
				</pre>
			</Show>
		</details>
	);
}
