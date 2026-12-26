import { useLocation } from "@solidjs/router";
import { createSignal, Loading, onSettled, Show } from "solid-js";
import { api, message, type Profile } from "./api";
import { AppContext } from "./app-context";
import { createConversationState } from "./pages/conversation/conversation-state";
import { Router } from "./router";
import "./style.css";
import styles from "./App.module.css";

function Navigation(props: { settingsAllowed: boolean }) {
	const location = useLocation();
	// Match the logical pathname because automatic anchor matching ignores the hash.
	const currentPath = () => location.pathname.replace(/\/+$/, "") || "/";
	return (
		<nav class={styles.navigation} aria-label="Pages">
			<a
				class={styles.navLink}
				href={Router.paths()}
				aria-current={currentPath() === "/" ? "page" : "false"}
			>
				<svg
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.5"
					aria-hidden="true"
				>
					<path d="M4 5h16v12H9l-5 3zM8 9h8m-8 4h5" />
				</svg>
				Conversation
			</a>
			<Show when={props.settingsAllowed}>
				<a
					class={styles.navLink}
					href={Router.paths.settings}
					aria-current={currentPath() === "/settings" ? "page" : "false"}
				>
					<svg
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="1.5"
						aria-hidden="true"
					>
						<path d="M4 6h16M4 12h16M4 18h16M9 3v6m6 0v6m-5 0v6" />
					</svg>
					Settings
				</a>
			</Show>
		</nav>
	);
}

export default function App() {
	const conversation = createConversationState();
	const [profiles, setProfiles] = createSignal<Profile[]>([
		{ id: "default", name: "Default" },
	]);
	const [access, setAccess] = createSignal<"loading" | "allowed" | "denied">(
		"loading",
	);
	const [accessStatus, setAccessStatus] = createSignal("");
	async function refreshProfiles() {
		const list = await api<Profile[]>("api/profiles");
		setProfiles(list);
		return list;
	}
	onSettled(() => {
		void (async () => {
			try {
				await api("api/editor");
				await refreshProfiles();
				setAccess("allowed");
			} catch (error) {
				setAccess("denied");
				setAccessStatus(`Configuration is unavailable: ${message(error)}`);
			}
		})();
	});
	return (
		<AppContext
			value={{
				profiles,
				setProfiles,
				access,
				accessStatus,
				refreshProfiles,
				conversation,
			}}
		>
			<Router>
				{(props) => (
					<div class={styles.appShell}>
						<button
							class={styles.skipLink}
							type="button"
							onClick={() => {
								document.getElementById("workspace")?.focus();
							}}
						>
							Skip to content
						</button>
						<aside class={styles.appRail} aria-label="Home Pi">
							<div class={styles.brand}>
								<svg
									width="40"
									height="40"
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									stroke-width="1.5"
									stroke-linecap="round"
									stroke-linejoin="round"
									aria-hidden="true"
								>
									<path d="m4 11 8-7 8 7M6 10v10h12V10m-9 3 2 2-2 2m4 0h2" />
								</svg>
								<strong>Home Pi</strong>
							</div>
							<Navigation settingsAllowed={access() === "allowed"} />
						</aside>
						<main id="workspace" class={styles.workspace} tabindex={-1}>
							<Loading fallback={<p>Loading…</p>}>{props.children}</Loading>
							<p class={styles.accessStatus} role="status" aria-live="polite">
								{accessStatus()}
							</p>
						</main>
					</div>
				)}
			</Router>
		</AppContext>
	);
}
