import { createMemo, createSignal, For, Show } from "solid-js";
import { api, jsonObject, jsonOptions, message } from "../../../api";
import pageStyles from "../SettingsPage.module.css";
import tabs from "../SettingsTabs.module.css";
import styles from "./SharedSettings.module.css";

export function createSharedSettings() {
	const [file, setFile] = createSignal("shared-settings.json");
	const [loadedFile, setLoadedFile] = createSignal<string | null>(null);
	const [text, setText] = createSignal("");
	const [savedText, setSavedText] = createSignal("");
	const [status, setStatus] = createSignal("");
	const [error, setError] = createSignal(false);
	const [busy, setBusy] = createSignal(false);
	const dirty = createMemo(
		() => loadedFile() !== null && text() !== savedText(),
	);

	async function load(name: string) {
		setBusy(true);
		setLoadedFile(null);
		setText("");
		setStatus("Loading…");
		setError(false);
		try {
			const value = await api<unknown>(`api/files/${name}`);
			const content = `${JSON.stringify(value, null, 2)}\n`;
			setLoadedFile(name);
			setText(content);
			setSavedText(content);
			setStatus("Loaded");
		} catch (err) {
			setStatus(message(err));
			setError(true);
		} finally {
			setBusy(false);
		}
	}
	function changeFile(name: string) {
		if (busy()) return false;
		if (name === file()) return true;
		if (dirty() && !window.confirm("Discard unsaved changes?")) return false;
		setFile(name);
		void load(name);
		return true;
	}
	function reload() {
		if (busy() || (dirty() && !window.confirm("Discard unsaved changes?")))
			return;
		void load(file());
	}
	function ensureLoaded() {
		if (!loadedFile() && !busy()) void load(file());
	}

	async function save() {
		const name = loadedFile();
		if (!name || name !== file() || busy()) return;
		let value: Record<string, unknown>;
		try {
			value = jsonObject(text());
		} catch (err) {
			setStatus(message(err));
			setError(true);
			return;
		}
		const content = text();
		setBusy(true);
		setError(false);
		try {
			await api(`api/files/${name}`, jsonOptions("PUT", value));
			setSavedText(content);
			setStatus("Saved");
		} catch (err) {
			setStatus(message(err));
			setError(true);
		} finally {
			setBusy(false);
		}
	}
	return {
		file,
		loadedFile,
		text,
		setText,
		status,
		error,
		busy,
		dirty,
		changeFile,
		ensureLoaded,
		reload,
		save,
	};
}

const views = [
	{ file: "shared-settings.json", label: "Default model" },
	{ file: "models.json", label: "Model definitions" },
	{ file: "auth.json", label: "Credentials" },
] as const;
const defaultFields = [
	{
		key: "defaultProvider",
		label: "Provider",
		hint: "Shared default provider ID.",
	},
	{ key: "defaultModel", label: "Model", hint: "Shared default model ID." },
] as const;

export default function SharedSettings(props: {
	state: ReturnType<typeof createSharedSettings>;
}) {
	const state = props.state;
	const [json, setJson] = createSignal(false);
	const [showCredentials, setShowCredentials] = createSignal(false);
	const isDefaults = () => state.file() === "shared-settings.json";
	const isCredentials = () => state.file() === "auth.json";
	const loaded = () => state.loadedFile() === state.file();
	const current = () => views.find(({ file }) => file === state.file());
	const defaults = createMemo(() => {
		if (!isDefaults() || !loaded()) return undefined;
		try {
			return jsonObject(state.text());
		} catch {
			return undefined;
		}
	});
	const showForm = () => isDefaults() && !json() && !!defaults();
	function editDefault(
		key: (typeof defaultFields)[number]["key"],
		value: string,
	) {
		const data = { ...defaults() };
		if (value) data[key] = value;
		else delete data[key];
		state.setText(`${JSON.stringify(data, null, 2)}\n`);
	}
	return (
		<div class={styles.providerContent}>
			<section class="panel" aria-labelledby="providers-heading">
				<header class="panel-heading">
					<div>
						<p class={pageStyles.eyebrow}>Shared across profiles</p>
						<h2 id="providers-heading">Providers</h2>
						<p class="muted">
							Manage the defaults, model definitions, and credentials available
							to all profiles.
						</p>
					</div>
				</header>
				<fieldset
					class={[tabs.viewTabs, tabs.panelTabs]}
					aria-label="Provider views"
				>
					<For each={views}>
						{({ file, label }) => (
							<button
								type="button"
								aria-pressed={state.file() === file ? "true" : "false"}
								aria-controls="provider-editor"
								disabled={state.busy()}
								onClick={() => {
									if (state.file() !== file && state.changeFile(file))
										setShowCredentials(false);
								}}
							>
								{label}
							</button>
						)}
					</For>
				</fieldset>
			</section>
			<section
				class="panel"
				id="provider-editor"
				aria-labelledby="provider-editor-heading"
			>
				<header class="panel-heading">
					<div>
						<h3 id="provider-editor-heading">{current()?.label}</h3>
						<Show when={isDefaults()}>
							<p class="muted">
								Applies when a profile leaves its provider or model unset.
							</p>
						</Show>
						<Show when={isCredentials()}>
							<p class="muted">
								Provider credentials are shared by all profiles.
							</p>
						</Show>
					</div>
					<Show
						when={isDefaults()}
						fallback={<code class="tag">{state.file()}</code>}
					>
						<fieldset
							class={[tabs.viewTabs, tabs.headerTabs]}
							aria-label="Default model editor view"
						>
							<button
								type="button"
								aria-pressed={!json() ? "true" : "false"}
								disabled={!defaults()}
								onClick={() => setJson(false)}
							>
								Form
							</button>
							<button
								type="button"
								aria-pressed={json() ? "true" : "false"}
								onClick={() => setJson(true)}
							>
								JSON
							</button>
						</fieldset>
					</Show>
				</header>
				<div class="panel-body">
					<Show when={isCredentials()}>
						<button
							type="button"
							class="secondary"
							aria-expanded={showCredentials() ? "true" : "false"}
							aria-controls="provider-fields"
							onClick={() => setShowCredentials(!showCredentials())}
						>
							{showCredentials() ? "Hide JSON editor" : "Show JSON editor"}
						</button>
					</Show>
					<div
						id="provider-fields"
						class={styles.providerFields}
						hidden={isCredentials() && !showCredentials()}
					>
						<Show
							when={loaded() && showForm()}
							fallback={
								<Show when={loaded() && (!isDefaults() || json())}>
									<label for="provider-json">JSON</label>
									<textarea
										id="provider-json"
										class="code"
										rows={12}
										spellcheck={false}
										autocomplete="off"
										value={state.text()}
										disabled={state.busy()}
										onInput={(event) =>
											state.setText(event.currentTarget.value)
										}
									/>
								</Show>
							}
						>
							<For each={defaultFields}>
								{({ key, label, hint }) => (
									<div class={styles.fieldRow}>
										<div>
											<label for={key}>{label}</label>
											<span
												class={["muted", styles.fieldHint]}
												id={`${key}-hint`}
											>
												{hint}
											</span>
										</div>
										<input
											id={key}
											aria-describedby={`${key}-hint`}
											value={
												typeof defaults()?.[key] === "string"
													? String(defaults()?.[key])
													: ""
											}
											disabled={
												state.busy() ||
												(defaults()?.[key] !== undefined &&
													typeof defaults()?.[key] !== "string")
											}
											placeholder={
												defaults()?.[key] === undefined
													? "Not set"
													: "Edit current value in JSON"
											}
											onInput={(event) =>
												editDefault(key, event.currentTarget.value)
											}
										/>
									</div>
								)}
							</For>
						</Show>
					</div>
				</div>
				<footer class="panel-actions actions">
					<span
						class={["status", { error: state.error() }]}
						role="status"
						aria-live="polite"
					>
						{state.status()}
					</span>
					<button
						type="button"
						class="secondary"
						disabled={state.busy()}
						onClick={state.reload}
					>
						Reload
					</button>
					<button
						type="button"
						disabled={
							state.busy() ||
							!loaded() ||
							(isCredentials() && !showCredentials())
						}
						onClick={state.save}
					>
						Save
					</button>
				</footer>
			</section>
		</div>
	);
}
