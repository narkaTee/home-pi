import { useBeforeLeave } from "@solidjs/router";
import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onSettled,
	Show,
	untrack,
} from "solid-js";
import { api, jsonObject, jsonOptions, message, type Profile } from "../api";
import { useAppContext } from "../app-context";
import SharedSettings, {
	createSharedSettings,
} from "../components/SharedSettings";

export default function Settings() {
	const { profiles, setProfiles, access, refreshProfiles } = useAppContext();
	const [profileId, setProfileId] = createSignal<string | null>(null);
	const [profileName, setProfileName] = createSignal("");
	const [profileJson, setProfileJson] = createSignal("");
	const [savedName, setSavedName] = createSignal("");
	const [savedJson, setSavedJson] = createSignal("");
	const [profileStatus, setProfileStatus] = createSignal("");
	const [profileError, setProfileError] = createSignal(false);
	const [busy, setBusy] = createSignal(false);
	const shared = createSharedSettings();
	const profileDirty = createMemo(
		() =>
			profileId() !== null &&
			(profileName() !== savedName() || profileJson() !== savedJson()),
	);
	const dirty = () => profileDirty() || shared.dirty();
	const profilePath = (id: string) => `api/profiles/${encodeURIComponent(id)}`;
	const errorProfile = (error: unknown) => {
		setProfileStatus(message(error));
		setProfileError(true);
	};
	async function selectProfile(id: string, list: Profile[], force = false) {
		if (!force && (busy() || id === profileId())) return;
		if (!force && profileDirty() && !window.confirm("Discard unsaved changes?"))
			return;
		setBusy(true);
		setProfileStatus("Loading…");
		setProfileError(false);
		try {
			const profile = list.find((item) => item.id === id);
			if (!profile) throw new Error("Profile not found");
			const settings = await api<Record<string, unknown>>(
				`${profilePath(id)}/settings`,
			);
			const text = `${JSON.stringify(settings, null, 2)}\n`;
			setProfileId(id);
			setProfileName(profile.name);
			setSavedName(profile.name);
			setProfileJson(text);
			setSavedJson(text);
			setProfileStatus("");
		} catch (error) {
			errorProfile(error);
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
			if (first) void selectProfile(first.id, list, true);
		},
	);
	useBeforeLeave((event) => {
		if (busy() || shared.busy()) {
			event.preventDefault();
			return;
		}
		if (dirty()) {
			event.preventDefault();
			if (window.confirm("Discard unsaved changes?")) event.retry(true);
		}
	});
	onSettled(() => {
		const beforeUnload = (event: BeforeUnloadEvent) => {
			if (dirty() || busy() || shared.busy()) {
				event.preventDefault();
				event.returnValue = "";
			}
		};
		window.addEventListener("beforeunload", beforeUnload);
		return () => window.removeEventListener("beforeunload", beforeUnload);
	});
	async function createProfile() {
		if (busy()) return;
		const name = window.prompt("New profile name:");
		if (name === null || !name.trim()) return;
		if (profileDirty() && !window.confirm("Discard unsaved changes?")) return;
		setBusy(true);
		try {
			const profile = await api<Profile>(
				"api/profiles",
				jsonOptions("POST", { name: name.trim() }),
			);
			const list = await refreshProfiles();
			await selectProfile(profile.id, list, true);
		} catch (error) {
			errorProfile(error);
		} finally {
			setBusy(false);
		}
	}
	async function saveProfile(event: SubmitEvent) {
		event.preventDefault();
		const id = profileId();
		if (!id || busy()) return;
		let settings: Record<string, unknown>;
		try {
			settings = jsonObject(profileJson());
		} catch (error) {
			errorProfile(error);
			return;
		}
		const name = profileName().trim();
		if (!name) {
			errorProfile("Name is required.");
			return;
		}
		const currentJson = profileJson();
		setBusy(true);
		setProfileError(false);
		try {
			if (currentJson !== savedJson()) {
				await api(`${profilePath(id)}/settings`, jsonOptions("PUT", settings));
				setSavedJson(currentJson);
			}
			if (name !== savedName()) {
				const updated = await api<Profile>(
					profilePath(id),
					jsonOptions("PUT", { name }),
				);
				setSavedName(updated.name);
				setProfileName(updated.name);
				setProfiles((list) =>
					list.map((item) => (item.id === id ? updated : item)),
				);
			} else setProfileName(name);
			setProfileStatus("Saved. Changes apply to new sessions.");
		} catch (error) {
			errorProfile(error);
		} finally {
			setBusy(false);
		}
	}
	async function deleteProfile() {
		const id = profileId();
		if (!id || id === "default" || busy()) return;
		if (
			!window.confirm(
				"Delete this profile and all its session history? This cannot be undone.",
			)
		)
			return;
		setBusy(true);
		try {
			await api(profilePath(id), { method: "DELETE" });
			setProfileId(null);
			const list = await refreshProfiles();
			await selectProfile("default", list, true);
		} catch (error) {
			errorProfile(error);
		} finally {
			setBusy(false);
		}
	}
	return (
		<Show
			when={access() === "allowed"}
			fallback={
				<p>
					{access() === "loading"
						? "Loading settings…"
						: "Settings are unavailable."}
				</p>
			}
		>
			<section class="card" aria-labelledby="settings-title">
				<div class="card-header">
					<h2 id="settings-title">Settings</h2>
					<p>
						Changes apply to new sessions. Trusted workspace configuration can
						add capabilities.
					</p>
				</div>
				<div class="settings-layout card-content">
					<aside aria-label="Profiles">
						<div class="list-heading">
							<h3>Profiles</h3>
							<button
								type="button"
								class="secondary"
								disabled={busy()}
								onClick={createProfile}
							>
								New
							</button>
						</div>
						<ul class="profile-list">
							<For each={profiles()}>
								{(profile) => (
									<li>
										<button
											type="button"
											class="profile-item"
											aria-current={
												profile.id === profileId() ? "true" : undefined
											}
											disabled={busy()}
											onClick={() => void selectProfile(profile.id, profiles())}
										>
											{profile.name}
										</button>
									</li>
								)}
							</For>
						</ul>
					</aside>
					<Show when={profileId()}>
						<div>
							<form onSubmit={saveProfile}>
								<label for="profile-name">Name</label>
								<input
									id="profile-name"
									type="text"
									required
									value={profileName()}
									disabled={busy()}
									onInput={(e) => setProfileName(e.currentTarget.value)}
								/>
								<label for="profile-json">Pi settings.json</label>
								<textarea
									id="profile-json"
									class="code"
									rows={16}
									spellcheck={false}
									required
									value={profileJson()}
									disabled={busy()}
									onInput={(e) => setProfileJson(e.currentTarget.value)}
								/>
								<div class="actions">
									<button
										type="button"
										class="secondary"
										disabled={busy() || profileId() === "default"}
										onClick={deleteProfile}
									>
										Delete
									</button>
									<button type="submit" disabled={busy()}>
										Save
									</button>
								</div>
							</form>
						</div>
					</Show>
				</div>
				<p
					class={["status", "settings-status", { error: profileError() }]}
					role="status"
					aria-live="polite"
				>
					{profileStatus()}
				</p>
				<SharedSettings state={shared} />
			</section>
		</Show>
	);
}
