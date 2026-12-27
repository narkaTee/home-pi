import { useBeforeLeave } from "@solidjs/router";
import { createSignal, onSettled, Show } from "solid-js";
import { message } from "../../api";
import { useAppContext } from "../../app-context";
import ProfileEditor from "./components/ProfileEditor";
import ProfileList from "./components/ProfileList";
import ProfilePackages from "./components/ProfilePackages";
import ServerEnvironment from "./components/ServerEnvironment";
import SettingsDetail from "./components/SettingsDetail";
import SharedSettings, {
	createSharedSettings,
} from "./components/SharedSettings";
import ToolBridge, { toolBridgeSettingsPath } from "./components/ToolBridge";
import { createProfileEditor } from "./profile-editor-state";
import styles from "./SettingsPage.module.css";
import tabs from "./SettingsTabs.module.css";

const serverViews = [
	{ id: "environment", label: "Environment", controls: "server-environment" },
	{
		id: "tool-bridge",
		label: "Tool Bridge",
		controls: "server-tool-bridge",
	},
] as const;
type ServerView = (typeof serverViews)[number]["id"];

const profileViews = [
	{
		id: "configuration",
		label: "Configuration",
		controls: "profile-configuration",
	},
	{ id: "packages", label: "Packages", controls: "profile-packages" },
] as const;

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
	const [serverView, setServerView] = createSignal<ServerView>("environment");
	const [toolBridgeAvailability, setToolBridgeAvailability] = createSignal<
		"idle" | "loading" | "available" | "disabled"
	>("idle");
	const [toolBridgeError, setToolBridgeError] = createSignal("");
	async function checkToolBridgeAvailability() {
		setToolBridgeAvailability("loading");
		setToolBridgeError("");
		try {
			const response = await fetch(toolBridgeSettingsPath);
			if (response.status === 404) {
				setToolBridgeAvailability("disabled");
				return;
			}
			if (!response.ok) throw new Error(`Request failed (${response.status}).`);
			const result: unknown = await response.json();
			if (
				!result ||
				typeof result !== "object" ||
				!("available" in result) ||
				result.available !== true
			)
				throw new Error("Invalid Tool Bridge availability response.");
			setToolBridgeAvailability("available");
		} catch (error) {
			// Network, HTTP, and decoding failures are shown in the Server panel.
			setToolBridgeError(message(error));
			setToolBridgeAvailability("idle");
		}
	}
	function openServer() {
		setSection("server");
		if (toolBridgeAvailability() === "idle") void checkToolBridgeAvailability();
	}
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
						onClick={openServer}
					>
						Server
					</button>
				</fieldset>
				<div id="settings-server" hidden={section() !== "server"}>
					<Show when={section() === "server"}>
						<SettingsDetail
							headingId="server-heading"
							title="Server"
							eyebrow="Shared across profiles"
							description="Manage settings for the running Pi server."
							viewsLabel="Server views"
							views={
								toolBridgeAvailability() === "available"
									? serverViews
									: serverViews.slice(0, 1)
							}
							activeView={serverView()}
							onViewChange={setServerView}
						>
							<Show when={toolBridgeError()}>
								{(error) => (
									<p class="status error" role="alert">
										Could not check Tool Bridge availability. {error()}
									</p>
								)}
							</Show>
							<Show
								when={serverView() === "tool-bridge"}
								fallback={<ServerEnvironment />}
							>
								<ToolBridge />
							</Show>
						</SettingsDetail>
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
							<SettingsDetail
								headingId="selected-profile-heading"
								title={
									profiles().find((item) => item.id === id)?.name ?? "Profile"
								}
								eyebrow="Selected profile"
								viewsLabel="Selected profile views"
								views={profileViews}
								activeView={profileView()}
								onViewChange={setProfileView}
							>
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
							</SettingsDetail>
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
