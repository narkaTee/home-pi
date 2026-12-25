import { createEffect, createMemo, createSignal, untrack } from "solid-js";
import {
	api,
	apiResult,
	jsonObject,
	jsonOptions,
	message,
	type Profile,
} from "../../api";
import type { AppContextValue } from "../../app-context";

type Settings = Record<string, unknown>;
export type PackageAction = "install" | "update" | "remove";
export type ProfilePackage = {
	source: string;
	filtered: boolean;
	installed: boolean;
	scope: "profile" | "workspace";
};
const profilePath = (id: string) => `api/profiles/${encodeURIComponent(id)}`;
const formatSettings = (settings: Settings) =>
	`${JSON.stringify(settings, null, 2)}\n`;

export function createProfileEditor({
	profiles,
	setProfiles,
	access,
	refreshProfiles,
}: Pick<
	AppContextValue,
	"profiles" | "setProfiles" | "access" | "refreshProfiles"
>) {
	const [id, setId] = createSignal<string | null>(null);
	const [name, setName] = createSignal("");
	// Keep the full JSON draft, including edits that do not parse yet.
	const [text, setText] = createSignal("");
	const [savedName, setSavedName] = createSignal("");
	const [imageProfile, setImageProfile] = createSignal("");
	const [savedImageProfile, setSavedImageProfile] = createSignal("");
	const imageProfiles = () =>
		profiles().filter((profile) => profile.id !== id());
	const [savedText, setSavedText] = createSignal("");
	const [revision, setRevision] = createSignal<string | null>(null);
	const [packages, setPackages] = createSignal<ProfilePackage[]>([]);
	const [packageStatus, setPackageStatus] = createSignal("");
	const [packageError, setPackageError] = createSignal(false);
	const [status, setStatus] = createSignal("");
	const [error, setError] = createSignal(false);
	const [busy, setBusy] = createSignal(false);
	const dirty = createMemo(
		() =>
			id() !== null &&
			(name() !== savedName() ||
				text() !== savedText() ||
				imageProfile() !== savedImageProfile()),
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
	function setSnapshot(settings: Settings, etag: string | null) {
		const content = formatSettings(settings);
		setText(content);
		setSavedText(content);
		setRevision(etag);
	}
	function revisionOptions(method: string, body: unknown) {
		const options = jsonOptions(method, body);
		const headers = new Headers(options.headers);
		const etag = revision();
		if (etag) headers.set("If-Match", etag);
		return { ...options, headers };
	}
	async function loadPackages(profileId: string) {
		setPackageStatus("");
		setPackageError(false);
		try {
			setPackages(
				await api<ProfilePackage[]>(`${profilePath(profileId)}/packages`),
			);
		} catch (error) {
			setPackages([]);
			setPackageStatus(message(error));
			setPackageError(true);
		}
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
			const result = await apiResult<Settings>(
				`${profilePath(nextId)}/settings`,
			);
			await loadPackages(nextId);
			setName(profile.name);
			setSavedName(profile.name);
			setImageProfile(profile.imageGenerationProfileId ?? "");
			setSavedImageProfile(profile.imageGenerationProfileId ?? "");
			setSnapshot(result.value, result.revision);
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
			const first = list[0];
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
				const result = await apiResult(
					`${profilePath(currentId)}/settings`,
					revisionOptions("PUT", settings),
				);
				setRevision(result.revision);
				setSavedText(currentText);
				await loadPackages(currentId);
			}
			const targetChanged = imageProfile() !== savedImageProfile();
			if (currentName !== savedName() || targetChanged) {
				const updated = await api<Profile>(
					profilePath(currentId),
					jsonOptions("PUT", {
						name: currentName,
						...(targetChanged && {
							imageGenerationProfileId: imageProfile() || null,
						}),
					}),
				);
				setSavedName(updated.name);
				setName(updated.name);
				setImageProfile(updated.imageGenerationProfileId ?? "");
				setSavedImageProfile(updated.imageGenerationProfileId ?? "");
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
	async function reload() {
		const currentId = id();
		if (!currentId || busy()) return;
		if (dirty() && !window.confirm("Discard unsaved changes?")) return;
		try {
			setBusy(true);
			await select(currentId, await refreshProfiles(), true);
		} catch (error) {
			reportError(error);
		} finally {
			setBusy(false);
		}
	}
	async function reloadPackages() {
		const currentId = id();
		if (!currentId || busy()) return;
		setBusy(true);
		try {
			await loadPackages(currentId);
		} finally {
			setBusy(false);
		}
	}
	async function changePackage(action: PackageAction, source: string) {
		const currentId = id();
		if (!currentId || busy() || !source.trim()) return false;
		setBusy(true);
		setPackageError(false);
		setPackageStatus(
			{ install: "Installing…", update: "Updating…", remove: "Removing…" }[
				action
			],
		);
		try {
			const result = await api<{ packages: ProfilePackage[] }>(
				`${profilePath(currentId)}/packages/${action}`,
				jsonOptions("POST", { source }),
			);
			setPackages(result.packages);
			setPackageStatus(
				"Done. Start a fresh session to use the updated packages.",
			);
			return true;
		} catch (error) {
			setPackageError(true);
			setPackageStatus(message(error));
			return false;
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
			const list = await refreshProfiles();
			if (list[0]) await select(list[0].id, list, true);
			else setStatus("");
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
		imageProfile,
		setImageProfile,
		imageProfiles,
		text,
		setText,
		parsed,
		setSettings: (settings: Settings) => setText(formatSettings(settings)),
		status,
		error,
		busy,
		dirty,
		packages,
		packageStatus,
		packageError,
		changePackage,
		reloadPackages,
		reload,
		select: (nextId: string) => select(nextId, profiles()),
		create,
		save,
		remove,
	};
}
