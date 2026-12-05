import { createEffect, createMemo, createSignal, untrack } from "solid-js";
import { api, jsonObject, jsonOptions, message, type Profile } from "./api";
import { useAppContext } from "./app-context";

type Settings = Record<string, unknown>;
const profilePath = (id: string) => `api/profiles/${encodeURIComponent(id)}`;
const formatSettings = (settings: Settings) =>
	`${JSON.stringify(settings, null, 2)}\n`;

export function createProfileEditor() {
	const { profiles, setProfiles, access, refreshProfiles } = useAppContext();
	const [id, setId] = createSignal<string | null>(null);
	const [name, setName] = createSignal("");
	// Keep the full JSON draft, including edits that do not parse yet.
	const [text, setText] = createSignal("");
	const [savedName, setSavedName] = createSignal("");
	const [savedText, setSavedText] = createSignal("");
	const [status, setStatus] = createSignal("");
	const [error, setError] = createSignal(false);
	const [busy, setBusy] = createSignal(false);
	const dirty = createMemo(
		() => id() !== null && (name() !== savedName() || text() !== savedText()),
	);
	const parsed = createMemo(() => {
		try {
			return { settings: jsonObject(text()) };
		} catch (error) {
			return { error: message(error) };
		}
	});
	function reportError(error: unknown) {
		setStatus(message(error));
		setError(true);
	}
	async function select(nextId: string, list: Profile[], force = false) {
		if (!force && (busy() || nextId === id())) return;
		if (!force && dirty() && !window.confirm("Discard unsaved changes?"))
			return;
		setBusy(true);
		setStatus("Loading…");
		setError(false);
		try {
			const profile = list.find((item) => item.id === nextId);
			if (!profile) throw new Error("Profile not found");
			const settings = await api<Settings>(`${profilePath(nextId)}/settings`);
			const content = formatSettings(settings);
			setName(profile.name);
			setSavedName(profile.name);
			setText(content);
			setSavedText(content);
			setId(nextId);
			setStatus("");
		} catch (error) {
			reportError(error);
		} finally {
			setBusy(false);
		}
	}
	createEffect(
		() => access(),
		(state) => {
			if (state !== "allowed") return;
			const list = untrack(profiles);
			const first = list.find((item) => item.id === "default") ?? list[0];
			if (first) void select(first.id, list, true);
		},
	);
	async function create() {
		if (busy()) return;
		const newName = window.prompt("New profile name:")?.trim();
		if (!newName) return;
		if (dirty() && !window.confirm("Discard unsaved changes?")) return;
		setBusy(true);
		try {
			const profile = await api<Profile>(
				"api/profiles",
				jsonOptions("POST", { name: newName }),
			);
			await select(profile.id, await refreshProfiles(), true);
		} catch (error) {
			reportError(error);
		} finally {
			setBusy(false);
		}
	}
	async function save() {
		const currentId = id();
		if (!currentId || busy()) return;
		const { settings, error } = parsed();
		if (!settings) {
			reportError(error);
			return;
		}
		const currentName = name().trim();
		if (!currentName) {
			reportError("Name is required.");
			return;
		}
		const currentText = text();
		setBusy(true);
		setError(false);
		try {
			if (currentText !== savedText()) {
				await api(
					`${profilePath(currentId)}/settings`,
					jsonOptions("PUT", settings),
				);
				setSavedText(currentText);
			}
			if (currentName !== savedName()) {
				const updated = await api<Profile>(
					profilePath(currentId),
					jsonOptions("PUT", { name: currentName }),
				);
				setSavedName(updated.name);
				setName(updated.name);
				setProfiles((list) =>
					list.map((item) => (item.id === currentId ? updated : item)),
				);
			} else setName(currentName);
			setStatus("Saved. Changes apply to new sessions.");
		} catch (error) {
			reportError(error);
		} finally {
			setBusy(false);
		}
	}
	async function remove() {
		const currentId = id();
		if (!currentId || currentId === "default" || busy()) return;
		if (
			!window.confirm(
				"Delete this profile and all its session history? This cannot be undone.",
			)
		)
			return;
		setBusy(true);
		try {
			await api(profilePath(currentId), { method: "DELETE" });
			setId(null);
			await select("default", await refreshProfiles(), true);
		} catch (error) {
			reportError(error);
		} finally {
			setBusy(false);
		}
	}
	return {
		id,
		name,
		setName,
		text,
		setText,
		parsed,
		setSettings: (settings: Settings) => setText(formatSettings(settings)),
		status,
		error,
		busy,
		dirty,
		select: (nextId: string) => select(nextId, profiles()),
		create,
		save,
		remove,
	};
}
