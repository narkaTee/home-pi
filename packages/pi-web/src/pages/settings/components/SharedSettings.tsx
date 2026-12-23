import { createMemo, createSignal } from "solid-js";
import { api, jsonObject, jsonOptions, message } from "../../../api";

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
		reload,
		save,
	};
}

export default function SharedSettings(props: {
	state: ReturnType<typeof createSharedSettings>;
}) {
	return (
		<details
			class="shared-settings"
			onToggle={(event) => {
				if (
					event.currentTarget.open &&
					!props.state.loadedFile() &&
					!props.state.busy()
				)
					props.state.reload();
			}}
		>
			<summary>Shared provider configuration</summary>
			<div class="card-content">
				<p>
					Only defaultProvider and defaultModel apply from global defaults.
					Credentials are visible in this editor and shared by all profiles.
				</p>
				<label for="file">Configuration file</label>
				<select
					id="file"
					value={props.state.file()}
					disabled={props.state.busy()}
					onChange={(event) => {
						if (!props.state.changeFile(event.currentTarget.value))
							event.currentTarget.value = props.state.file();
					}}
				>
					<option value="shared-settings.json">Global model defaults</option>
					<option>models.json</option>
					<option>auth.json</option>
				</select>
				<label for="json">JSON</label>
				<textarea
					id="json"
					class="code"
					rows={12}
					spellcheck={false}
					value={props.state.text()}
					disabled={props.state.busy()}
					onInput={(event) => props.state.setText(event.currentTarget.value)}
				/>
				<div class="actions">
					<span
						class={["status", { error: props.state.error() }]}
						role="status"
						aria-live="polite"
					>
						{props.state.status()}
					</span>
					<button
						type="button"
						class="secondary"
						disabled={props.state.busy()}
						onClick={props.state.reload}
					>
						Reload
					</button>
					<button
						type="button"
						disabled={
							props.state.busy() ||
							props.state.loadedFile() !== props.state.file()
						}
						onClick={props.state.save}
					>
						Save
					</button>
				</div>
			</div>
		</details>
	);
}
