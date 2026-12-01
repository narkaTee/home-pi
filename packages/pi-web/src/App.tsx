import { createSignal, Loading, onSettled, Show } from "solid-js";
import { api, message, type Profile } from "./api";
import { AppContext } from "./app-context";
import { createConversationState } from "./components/Conversation";
import { Router } from "./router";
import "./style.css";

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
							<nav class="navigation" aria-label="Pages">
								<a class="nav-link" href={Router.paths()}>
									Conversation
								</a>
								<Show when={access() === "allowed"}>
									<a class="nav-link" href={Router.paths.settings}>
										Settings
									</a>
								</Show>
							</nav>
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
