import { $, api, jsonOptions, setStatus } from "./api.js";
import { setPromptProfiles } from "./conversation.js";

let profiles = [];
let selected = null;
let savedName = "";
let savedJson = "";
let loadedFile = null;
let savedFile = "";
let busy = false;
let sharedBusy = false;
export function isBusy() {
	return busy || sharedBusy;
}

function profileDirty() {
	return (
		selected !== null &&
		($("profile-name").value !== savedName ||
			$("profile-json").value !== savedJson)
	);
}
function fileDirty() {
	return loadedFile !== null && $("json").value !== savedFile;
}
export function isDirty() {
	return profileDirty() || fileDirty();
}
function confirmDiscard() {
	return window.confirm("Discard unsaved changes?");
}
export function discardChanges() {
	if (isDirty() && !confirmDiscard()) return false;
	if (selected) {
		$("profile-name").value = savedName;
		$("profile-json").value = savedJson;
	}
	if (loadedFile) $("json").value = savedFile;
	return true;
}
function setBusy(value) {
	busy = value;
	for (const id of [
		"create-profile",
		"profile-name",
		"profile-json",
		"save-profile",
		"delete-profile",
	])
		$(id).disabled = value;
	$("delete-profile").disabled = value || selected === "default";
	for (const button of $("profile-list").querySelectorAll("button"))
		button.disabled = value;
}
function renderProfiles() {
	$("profile-list").replaceChildren();
	for (const profile of profiles) {
		const item = document.createElement("li");
		const button = document.createElement("button");
		button.type = "button";
		button.textContent = profile.name;
		button.className = "profile-item";
		if (profile.id === selected) button.setAttribute("aria-current", "true");
		button.disabled = busy;
		button.addEventListener("click", () => selectProfile(profile.id));
		item.append(button);
		$("profile-list").append(item);
	}
	setPromptProfiles(profiles);
}
async function refreshProfiles() {
	profiles = JSON.parse(await api("api/profiles"));
	renderProfiles();
}
async function selectProfile(id, force = false) {
	if (busy || (id === selected && !force)) return;
	if (profileDirty() && !confirmDiscard()) return;
	setBusy(true);
	setStatus("profile-status", "Loading…");
	try {
		const profile = profiles.find((item) => item.id === id);
		if (!profile) throw new Error("Profile not found");
		const settings = JSON.parse(
			await api(`api/profiles/${encodeURIComponent(id)}/settings`),
		);
		selected = id;
		savedName = profile.name;
		savedJson = `${JSON.stringify(settings, null, 2)}\n`;
		$("profile-name").value = savedName;
		$("profile-json").value = savedJson;
		$("profile-editor").hidden = false;
		renderProfiles();
		setStatus("profile-status", "");
	} catch (error) {
		setStatus("profile-status", error.message, true);
	} finally {
		setBusy(false);
	}
}

export async function initializeSettings() {
	await refreshProfiles();
	await selectProfile(
		profiles.some((item) => item.id === "default")
			? "default"
			: profiles[0]?.id,
	);
}

$("create-profile").addEventListener("click", async () => {
	if (busy) return;
	const name = window.prompt("New profile name:");
	if (name === null || !name.trim()) return;
	if (profileDirty() && !confirmDiscard()) return;
	setBusy(true);
	try {
		const profile = JSON.parse(
			await api("api/profiles", jsonOptions("POST", { name: name.trim() })),
		);
		await refreshProfiles();
		// The current editor's changes were explicitly discarded above.
		if (selected) {
			$("profile-name").value = savedName;
			$("profile-json").value = savedJson;
		}
		setBusy(false);
		await selectProfile(profile.id);
	} catch (error) {
		setStatus("profile-status", error.message, true);
	} finally {
		setBusy(false);
	}
});

$("profile-form").addEventListener("submit", async (event) => {
	event.preventDefault();
	if (busy || !selected) return;
	let settings;
	try {
		settings = JSON.parse($("profile-json").value);
		if (!settings || typeof settings !== "object" || Array.isArray(settings))
			throw new Error("Settings must be a JSON object.");
	} catch (error) {
		setStatus("profile-status", error.message, true);
		return;
	}
	const name = $("profile-name").value.trim();
	if (!name) {
		setStatus("profile-status", "Name is required.", true);
		return;
	}
	const path = `api/profiles/${encodeURIComponent(selected)}`;
	setBusy(true);
	try {
		if ($("profile-json").value !== savedJson) {
			await api(`${path}/settings`, jsonOptions("PUT", settings));
			savedJson = $("profile-json").value;
		}
		if (name !== savedName) {
			const profile = JSON.parse(await api(path, jsonOptions("PUT", { name })));
			savedName = profile.name;
			$("profile-name").value = savedName;
			profiles = profiles.map((item) =>
				item.id === profile.id ? profile : item,
			);
			renderProfiles();
		}
		$("profile-name").value = savedName;
		setStatus("profile-status", "Saved. Changes apply to new sessions.");
	} catch (error) {
		setStatus("profile-status", error.message, true);
	} finally {
		setBusy(false);
	}
});

$("delete-profile").addEventListener("click", async () => {
	if (busy || !selected || selected === "default") return;
	if (
		!window.confirm("Delete this profile and its files? This cannot be undone.")
	)
		return;
	setBusy(true);
	try {
		await api(`api/profiles/${encodeURIComponent(selected)}`, {
			method: "DELETE",
		});
		selected = null;
		$("profile-editor").hidden = true;
		await refreshProfiles();
		setBusy(false);
		await selectProfile("default");
	} catch (error) {
		setStatus("profile-status", error.message, true);
	} finally {
		setBusy(false);
	}
});

async function loadFile() {
	if (fileDirty() && !confirmDiscard()) return;
	const name = $("file").value;
	sharedBusy = true;
	$("load").disabled = true;
	$("file").disabled = true;
	$("json").disabled = true;
	$("save").disabled = true;
	setStatus("config-status", "Loading…");
	try {
		const content = await api(`api/files/${name}`);
		loadedFile = name;
		savedFile = content;
		$("json").value = content;
		setStatus("config-status", "Loaded");
	} catch (error) {
		setStatus("config-status", error.message, true);
	} finally {
		sharedBusy = false;
		$("load").disabled = false;
		$("file").disabled = false;
		$("json").disabled = false;
		$("save").disabled = loadedFile !== name;
	}
}
$("file").addEventListener("change", () => {
	if (fileDirty() && !confirmDiscard()) {
		$("file").value = loadedFile;
		return;
	}
	loadedFile = null;
	$("save").disabled = true;
	$("json").value = "";
	setStatus("config-status", "Select Load to open this file.");
});
$("load").addEventListener("click", loadFile);
$("save").addEventListener("click", async () => {
	try {
		if (loadedFile !== $("file").value)
			throw new Error("Load the selected file before saving.");
		const value = JSON.parse($("json").value);
		sharedBusy = true;
		$("save").disabled = true;
		$("json").disabled = true;
		$("file").disabled = true;
		$("load").disabled = true;
		await api(`api/files/${loadedFile}`, jsonOptions("PUT", value));
		savedFile = $("json").value;
		setStatus("config-status", "Saved");
	} catch (error) {
		setStatus("config-status", error.message, true);
	} finally {
		sharedBusy = false;
		$("save").disabled = loadedFile === null;
		$("json").disabled = false;
		$("file").disabled = false;
		$("load").disabled = false;
	}
});
