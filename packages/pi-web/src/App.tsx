import { useLocation } from "@solidjs/router";
import { createSignal, Loading, onSettled, Show } from "solid-js";
import { api, message, type Profile } from "./api";
import { AppContext } from "./app-context";
import { createConversationState } from "./pages/conversation/conversation-state";
import { Router } from "./router";
import "./style.css";

function Navigation(props: { settingsAllowed: boolean }) {
	const location = useLocation();
	// Match the logical pathname because automatic anchor matching ignores the hash.
	const currentPath = () => location.pathname.replace(/\/+$/, "") || "/";
	return (
		<nav class="navigation" aria-label="Pages">
			<a
				class="nav-link"
				href={Router.paths()}
				aria-current={currentPath() === "/" ? "page" : "false"}
			>
				Conversation
			</a>
			<Show when={props.settingsAllowed}>
				<a
					class="nav-link"
					href={Router.paths.settings}
					aria-current={currentPath() === "/settings" ? "page" : "false"}
				>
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
					<>
						<header class="header">
							<div class="header-inner">
								<h1>home-pi</h1>
								<span class="subtitle">Pi assistant</span>
							</div>
						</header>
						<main>
							<Navigation settingsAllowed={access() === "allowed"} />
							<Loading fallback={<p>Loading…</p>}>{props.children}</Loading>
							<p class="access-status" role="status" aria-live="polite">
								{accessStatus()}
							</p>
						</main>
					</>
				)}
			</Router>
		</AppContext>
	);
}
