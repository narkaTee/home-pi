import { useBeforeLeave } from "@solidjs/router";
import { createSignal, onSettled, Show } from "solid-js";
import { useAppContext } from "../../app-context";
import ProfileEditor from "./components/ProfileEditor";
import ProfileList from "./components/ProfileList";
import ProfilePackages from "./components/ProfilePackages";
import ServerEnvironment from "./components/ServerEnvironment";
import SharedSettings, {
	createSharedSettings,
} from "./components/SharedSettings";
import { createProfileEditor } from "./profile-editor-state";
import styles from "./SettingsPage.module.css";
import tabs from "./SettingsTabs.module.css";

export default function SettingsPage() {
	const context = useAppContext();
	const { profiles, access } = context;
	const profile = createProfileEditor(context);
	const shared = createSharedSettings();
	const [section, setSection] = createSignal<
		"profiles" | "providers" | "server"
	>("profiles");
	const [profileView, setProfileView] = createSignal<
		"configuration" | "packages"
	>("configuration");
	const dirty = () => profile.dirty() || shared.dirty();
	const busy = () => profile.busy() || shared.busy();
	useBeforeLeave((event) => {
		if (busy()) {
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
			if (dirty() || busy()) {
				event.preventDefault();
				event.returnValue = "";
			}
		};
		window.addEventListener("beforeunload", beforeUnload);
		return () => window.removeEventListener("beforeunload", beforeUnload);
	});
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
			<section aria-labelledby="settings-title">
				<header class="page-heading">
					<h1 id="settings-title">Settings</h1>
					<p>
						Changes apply to new sessions. Trusted workspace configuration can
						add capabilities.
					</p>
				</header>
				<fieldset
					class={[tabs.viewTabs, tabs.topTabs]}
					aria-label="Settings sections"
				>
					<button
						type="button"
						aria-pressed={section() === "profiles" ? "true" : "false"}
						aria-controls="settings-profiles"
						onClick={() => setSection("profiles")}
					>
						Profiles
					</button>
					<button
						type="button"
						aria-pressed={section() === "providers" ? "true" : "false"}
						aria-controls="settings-providers"
						onClick={() => {
							setSection("providers");
							shared.ensureLoaded();
						}}
					>
						Providers
					</button>
					<button
						type="button"
						aria-pressed={section() === "server" ? "true" : "false"}
						aria-controls="settings-server"
						onClick={() => setSection("server")}
					>
						Server
					</button>
				</fieldset>
				<div id="settings-server" hidden={section() !== "server"}>
					<Show when={section() === "server"}>
						<div class={styles.panelStack}>
							<section class="panel" aria-labelledby="server-heading">
								<header class="panel-heading">
									<div>
										<p class={styles.eyebrow}>Shared across profiles</p>
										<h2 id="server-heading">Server</h2>
										<p class="muted">
											Manage settings for the running Pi server.
										</p>
									</div>
								</header>
								<fieldset
									class={[tabs.viewTabs, tabs.panelTabs]}
									aria-label="Server views"
								>
									<button
										type="button"
										aria-pressed="true"
										aria-controls="server-environment"
									>
										Environment
									</button>
								</fieldset>
							</section>
							<ServerEnvironment />
						</div>
					</Show>
				</div>
				<div
					class="split-layout"
					id="settings-profiles"
					hidden={section() !== "profiles"}
				>
					<ProfileList
						profiles={profiles()}
						selectedId={profile.id()}
						busy={profile.busy()}
						onCreate={profile.create}
						onSelect={profile.select}
					/>
					<Show when={profile.id()} keyed>
						{(id) => (
							<div class={styles.panelStack}>
								<header class="panel">
									<div class="panel-heading">
										<div>
											<p class={styles.eyebrow}>Selected profile</p>
											<h2>{profiles().find((item) => item.id === id)?.name}</h2>
										</div>
									</div>
									<fieldset
										class={[tabs.viewTabs, tabs.panelTabs]}
										aria-label="Selected profile views"
									>
										<button
											type="button"
											aria-pressed={
												profileView() === "configuration" ? "true" : "false"
											}
											aria-controls="profile-configuration"
											onClick={() => setProfileView("configuration")}
										>
											Configuration
										</button>
										<button
											type="button"
											aria-pressed={
												profileView() === "packages" ? "true" : "false"
											}
											aria-controls="profile-packages"
											onClick={() => setProfileView("packages")}
										>
											Packages
										</button>
									</fieldset>
								</header>
								<div
									id="profile-configuration"
									class="panel"
									hidden={profileView() !== "configuration"}
								>
									<ProfileEditor id={id} state={profile} />
								</div>
								<div
									id="profile-packages"
									class="panel"
									hidden={profileView() !== "packages"}
								>
									<ProfilePackages
										busy={profile.busy()}
										packages={profile.packages()}
										error={profile.packageError()}
										status={profile.packageStatus()}
										onChange={profile.changePackage}
										onReload={profile.reloadPackages}
									/>
								</div>
							</div>
						)}
					</Show>
					<p
						class={[
							"status",
							styles.settingsStatus,
							{ error: profile.error() },
						]}
						role="status"
						aria-live="polite"
					>
						{profile.status()}
					</p>
				</div>
				<div id="settings-providers" hidden={section() !== "providers"}>
					<SharedSettings state={shared} />
				</div>
			</section>
		</Show>
	);
}
