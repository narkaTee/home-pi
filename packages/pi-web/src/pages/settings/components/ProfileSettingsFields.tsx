import { createMemo, For, Show } from "solid-js";
import styles from "./ProfileSettingsFields.module.css";

const thinkingLevels = [
	"off",
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
];

function isObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function TextOverride(props: {
	id: string;
	label: string;
	value: unknown;
	onInput: (value: string) => void;
}) {
	const unsupported = () =>
		props.value !== undefined && typeof props.value !== "string";
	return (
		<>
			<label for={props.id}>{props.label}</label>
			<input
				id={props.id}
				type="text"
				value={typeof props.value === "string" ? props.value : ""}
				placeholder={unsupported() ? "Edit current value in JSON" : "Not set"}
				disabled={unsupported()}
				onInput={(event) => props.onInput(event.currentTarget.value)}
			/>
		</>
	);
}

export default function ProfileSettingsFields(props: {
	settings: Record<string, unknown>;
	busy: boolean;
	onChange: (settings: Record<string, unknown>) => void;
}) {
	const thinking = () => {
		const value = props.settings.defaultThinkingLevel;
		if (value === undefined) return "";
		return typeof value === "string" && thinkingLevels.includes(value)
			? value
			: "unsupported";
	};
	const retry = createMemo(() => {
		const value = props.settings.retry;
		return isObject(value) ? value : undefined;
	});
	const retryEnabled = () => {
		if (props.settings.retry !== undefined && !retry()) return "unsupported";
		const enabled = retry()?.enabled;
		if (enabled === undefined) return "";
		return typeof enabled === "boolean" ? String(enabled) : "unsupported";
	};
	function setField(key: string, value: unknown) {
		const settings = { ...props.settings };
		if (value === undefined) delete settings[key];
		else settings[key] = value;
		props.onChange(settings);
	}
	function setRetryEnabled(value: string) {
		const next = { ...retry() };
		if (value === "") delete next.enabled;
		else next.enabled = value === "true";
		setField("retry", Object.keys(next).length ? next : undefined);
	}
	return (
		<fieldset class={styles.profileSettingsFields} disabled={props.busy}>
			<legend>Profile overrides</legend>
			<p>
				Not set leaves the setting to Pi. Other settings are available in JSON.
			</p>
			<TextOverride
				id="profile-provider"
				label="Default provider"
				value={props.settings.defaultProvider}
				onInput={(value) => setField("defaultProvider", value || undefined)}
			/>
			<TextOverride
				id="profile-model"
				label="Default model"
				value={props.settings.defaultModel}
				onInput={(value) => setField("defaultModel", value || undefined)}
			/>
			<label for="profile-thinking">Default thinking level</label>
			<select
				id="profile-thinking"
				value={thinking()}
				disabled={thinking() === "unsupported"}
				onChange={(event) =>
					setField(
						"defaultThinkingLevel",
						event.currentTarget.value || undefined,
					)
				}
			>
				<option value="">Not set</option>
				<For each={thinkingLevels}>
					{(level) => <option value={level}>{level}</option>}
				</For>
				<Show when={thinking() === "unsupported"}>
					<option value="unsupported">Edit current value in JSON</option>
				</Show>
			</select>
			<label for="profile-retry">Retry</label>
			<select
				id="profile-retry"
				value={retryEnabled()}
				disabled={retryEnabled() === "unsupported"}
				onChange={(event) => setRetryEnabled(event.currentTarget.value)}
			>
				<option value="">Not set</option>
				<option value="true">On</option>
				<option value="false">Off</option>
				<Show when={retryEnabled() === "unsupported"}>
					<option value="unsupported">Edit current value in JSON</option>
				</Show>
			</select>
		</fieldset>
	);
}
