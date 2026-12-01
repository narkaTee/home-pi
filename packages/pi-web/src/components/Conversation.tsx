import { createMemo, createSignal, For, Show } from "solid-js";
import {
	api,
	jsonOptions,
	message,
	type PiMessage,
	type Profile,
	type PromptResult,
} from "../api";

export function createConversationState() {
	const [selected, setSelected] = createSignal("default");
	const [prompt, setPrompt] = createSignal("");
	const [busy, setBusy] = createSignal(false);
	const [status, setStatus] = createSignal("");
	const [response, setResponse] = createSignal("");
	const [diagnostics, setDiagnostics] = createSignal("");
	const [error, setError] = createSignal(false);
	const [hasResponse, setHasResponse] = createSignal(false);
	return {
		selected,
		setSelected,
		prompt,
		setPrompt,
		busy,
		setBusy,
		status,
		setStatus,
		response,
		setResponse,
		diagnostics,
		setDiagnostics,
		error,
		setError,
		hasResponse,
		setHasResponse,
	};
}

export default function Conversation(props: {
	profiles: Profile[];
	state: ReturnType<typeof createConversationState>;
}) {
	const {
		selected,
		setSelected,
		prompt,
		setPrompt,
		busy,
		setBusy,
		status,
		setStatus,
		response,
		setResponse,
		diagnostics,
		setDiagnostics,
		error,
		setError,
		hasResponse,
		setHasResponse,
	} = props.state;
	const effectiveProfile = createMemo(() =>
		props.profiles.some((profile) => profile.id === selected())
			? selected()
			: "default",
	);
	async function send(event: SubmitEvent) {
		event.preventDefault();
		setBusy(true);
		setStatus("Waiting for Pi…");
		setError(false);
		setResponse("");
		setDiagnostics("");
		setHasResponse(false);
		try {
			const result = await api<PromptResult>(
				"api/prompt",
				jsonOptions("POST", {
					prompt: prompt(),
					profileId: effectiveProfile(),
				}),
			);
			const assistant = (Array.isArray(result.messages) ? result.messages : [])
				.filter((item: PiMessage) => item.role === "assistant")
				.at(-1);
			const text = (assistant?.content || [])
				.filter((part) => part.type === "text")
				.map((part) => part.text)
				.join("\n");
			setResponse(
				text ||
					assistant?.errorMessage ||
					result.error ||
					"No text response. See session diagnostics.",
			);
			setHasResponse(true);
			setDiagnostics(JSON.stringify(result, null, 2));
			setStatus("");
		} catch (err) {
			setStatus(message(err));
			setError(true);
			setDiagnostics(message(err));
		} finally {
			setBusy(false);
		}
	}
	return (
		<section class="card" aria-labelledby="conversation-title">
			<div class="card-header">
				<h2 id="conversation-title">Conversation</h2>
				<p>
					Send a one-shot prompt to a profile. Each prompt starts a new session.
				</p>
			</div>
			<form class="card-content" onSubmit={send}>
				<label for="prompt-profile">Profile</label>
				<select
					id="prompt-profile"
					value={effectiveProfile()}
					onChange={(e) => setSelected(e.currentTarget.value)}
				>
					<For each={props.profiles}>
						{(profile) => <option value={profile.id}>{profile.name}</option>}
					</For>
				</select>
				<label for="prompt">Prompt</label>
				<textarea
					id="prompt"
					rows={4}
					placeholder="Ask a question"
					required
					value={prompt()}
					onInput={(e) => setPrompt(e.currentTarget.value)}
				/>
				<div class="actions">
					<span
						class={["status", { error: error() }]}
						role="status"
						aria-live="polite"
					>
						{status()}
					</span>
					<button type="submit" disabled={busy()}>
						Send
					</button>
				</div>
			</form>
			<Show when={hasResponse()}>
				<div class="card-content response">
					<h3>Response</h3>
					<div class="response-text">{response()}</div>
				</div>
			</Show>
			<Show when={diagnostics()}>
				<details class="diagnostics" open={error()}>
					<summary>Session diagnostics</summary>
					<p>
						Raw messages, events and errors may contain sensitive information.
					</p>
					<pre>{diagnostics()}</pre>
				</details>
			</Show>
		</section>
	);
}
