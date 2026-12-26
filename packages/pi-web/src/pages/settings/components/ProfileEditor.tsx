import { createSignal, For, Show, untrack } from "solid-js";
import type { createProfileEditor } from "../profile-editor-state";
import styles from "../SettingsTabs.module.css";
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
	const missingTarget = () =>
		state.imageProfile() &&
		!state.imageProfiles().some(({ id }) => id === state.imageProfile());
	return (
		<form
			aria-label="Profile editor"
			class="panel-body"
			onSubmit={(event) => {
				event.preventDefault();
				if (!jsonError()) void state.save();
			}}
		>
			<header class={styles.editorHeading}>
				<h3>Configuration</h3>
				<fieldset class={styles.editorModes} aria-label="Settings editor mode">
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
			</header>
			<label for="profile-name">Name</label>
			<input
				id="profile-name"
				type="text"
				required
				value={state.name()}
				disabled={state.busy()}
				onInput={(event) => state.setName(event.currentTarget.value)}
			/>
			<label for="image-generation-profile">Image generation profile</label>
			<select
				id="image-generation-profile"
				disabled={state.busy()}
				onChange={(event) => state.setImageProfile(event.currentTarget.value)}
			>
				<option value="" selected={!state.imageProfile()}>
					Disabled
				</option>
				<Show when={missingTarget()}>
					<option value={state.imageProfile()} selected>
						{state.imageProfile()} (unavailable)
					</option>
				</Show>
				<For each={state.imageProfiles()}>
					{(profile) => (
						<option
							value={profile.id}
							selected={profile.id === state.imageProfile()}
						>
							{profile.name}
						</option>
					)}
				</For>
			</select>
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
							class={["status", "error", styles.jsonError]}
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
				<Show when={props.id === "default"}>
					<p class="status">The built-in Default profile can’t be deleted.</p>
				</Show>
				<button
					type="button"
					class="danger"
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
