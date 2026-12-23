import { useBeforeLeave } from "@solidjs/router";
import { onSettled, Show } from "solid-js";
import { useAppContext } from "../../app-context";
import ProfileEditor from "./components/ProfileEditor";
import ProfileList from "./components/ProfileList";
import ProfilePackages from "./components/ProfilePackages";
import SharedSettings, {
	createSharedSettings,
} from "./components/SharedSettings";
import { createProfileEditor } from "./profile-editor-state";

export default function SettingsPage() {
	const context = useAppContext();
	const { profiles, access } = context;
	const profile = createProfileEditor(context);
	const shared = createSharedSettings();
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
			<section class="card" aria-labelledby="settings-title">
				<div class="card-header">
					<h2 id="settings-title">Settings</h2>
					<p>
						Changes apply to new sessions. Trusted workspace configuration can
						add capabilities.
					</p>
				</div>
				<div class="settings-layout card-content">
					<ProfileList
						profiles={profiles()}
						selectedId={profile.id()}
						busy={profile.busy()}
						onCreate={profile.create}
						onSelect={profile.select}
					/>
					<Show when={profile.id()} keyed>
						{(id) => (
							<div class="profile-content">
								<ProfileEditor id={id} state={profile} />
								<ProfilePackages
									busy={profile.busy()}
									packages={profile.packages()}
									error={profile.packageError()}
									status={profile.packageStatus()}
									onChange={profile.changePackage}
									onReload={profile.reloadPackages}
								/>
							</div>
						)}
					</Show>
				</div>
				<p
					class={["status", "settings-status", { error: profile.error() }]}
					role="status"
					aria-live="polite"
				>
					{profile.status()}
				</p>
				<SharedSettings state={shared} />
			</section>
		</Show>
	);
}
