import { createSignal, Show, untrack } from "solid-js";
import type { createProfileEditor } from "../profile-editor-state";
import ProfileSettingsFields from "./ProfileSettingsFields";

export default function ProfileEditor(props: {
	id: string;
	state: ReturnType<typeof createProfileEditor>;
}) {
	const state = props.state;
	const [mode, setMode] = createSignal<"form" | "json">(
		untrack(() => (state.parsed().settings ? "form" : "json")),
	);
	const jsonError = () => state.parsed().error;
	return (
		<form
			aria-label="Profile editor"
			onSubmit={(event) => {
				event.preventDefault();
				if (!jsonError()) void state.save();
			}}
		>
			<label for="profile-name">Name</label>
			<input
				id="profile-name"
				type="text"
				required
				value={state.name()}
				disabled={state.busy()}
				onInput={(event) => state.setName(event.currentTarget.value)}
			/>
			<fieldset class="editor-modes" aria-label="Settings editor mode">
				<button
					type="button"
					class={mode() === "form" ? undefined : "secondary"}
					aria-pressed={mode() === "form" ? "true" : "false"}
					disabled={state.busy() || Boolean(jsonError())}
					onClick={() => setMode("form")}
				>
					Form
				</button>
				<button
					type="button"
					class={mode() === "json" ? undefined : "secondary"}
					aria-pressed={mode() === "json" ? "true" : "false"}
					disabled={state.busy()}
					onClick={() => setMode("json")}
				>
					JSON
				</button>
			</fieldset>
			<Show
				when={mode() === "form" && state.parsed().settings}
				fallback={
					<>
						<label for="profile-json">Pi settings.json</label>
						<textarea
							id="profile-json"
							class="code"
							rows={16}
							spellcheck={false}
							value={state.text()}
							disabled={state.busy()}
							aria-invalid={jsonError() ? "true" : "false"}
							aria-describedby={jsonError() ? "profile-json-error" : undefined}
							onInput={(event) => state.setText(event.currentTarget.value)}
						/>
						<p
							id="profile-json-error"
							class="status error json-error"
							aria-live="polite"
						>
							{jsonError() &&
								`Fix the JSON to save or switch to Form. ${jsonError()}`}
						</p>
					</>
				}
			>
				{(settings) => (
					<ProfileSettingsFields
						settings={settings()}
						busy={state.busy()}
						onChange={state.setSettings}
					/>
				)}
			</Show>
			<div class="actions">
				<button
					type="button"
					class="secondary"
					disabled={state.busy() || props.id === "default"}
					onClick={state.remove}
				>
					Delete
				</button>
				<button type="submit" disabled={state.busy() || Boolean(jsonError())}>
					Save
				</button>
			</div>
		</form>
	);
}
