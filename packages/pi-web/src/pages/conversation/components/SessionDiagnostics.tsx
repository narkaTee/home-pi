import { createSignal, Show } from "solid-js";
import type { Message, SessionEvent } from "../../../session-client";
import styles from "./SessionDiagnostics.module.css";

export default function SessionDiagnostics(props: {
	messages: Message[];
	events: SessionEvent[];
}) {
	const [diagnosticsOpen, setDiagnosticsOpen] = createSignal(false);
	return (
		<details
			class={styles.diagnostics}
			onToggle={(event) => setDiagnosticsOpen(event.currentTarget.open)}
		>
			<summary>Session diagnostics</summary>
			<p>Raw messages and recent events may contain sensitive information.</p>
			<Show when={diagnosticsOpen()}>
				<label for="diagnostics-json">Diagnostics (JSON)</label>
				<textarea
					id="diagnostics-json"
					class="code"
					readonly
					rows={10}
					value={JSON.stringify(
						{ messages: props.messages, events: props.events },
						null,
						2,
					)}
				/>
			</Show>
		</details>
	);
}
