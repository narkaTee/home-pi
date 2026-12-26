import { For } from "solid-js";
import type { Profile } from "../../../api";
import type { SessionSummary } from "../../../session-client";
import selection from "../../../styles/SelectionList.module.css";
import styles from "./SessionSidebar.module.css";

export default function SessionSidebar(props: {
	profiles: Profile[];
	profile: string;
	sessions: SessionSummary[];
	selectedSession?: string;
	connected: boolean;
	working: boolean;
	chatEnabled: boolean;
	imageEnabled: boolean;
	onChangeProfile: (id: string) => void;
	onStartDraft: () => void;
	onOpen: (id: string) => void;
}) {
	const startLabel = () => (props.imageEnabled ? "New image" : "New session");
	const canStart = () =>
		props.connected &&
		!props.working &&
		(props.imageEnabled || props.chatEnabled);
	return (
		<aside class="panel" aria-labelledby="sessions-heading">
			<div class={styles.sessionSidebarProfile}>
				<label for="prompt-profile">Profile</label>
				<select
					id="prompt-profile"
					value={props.profile}
					disabled={!props.connected || props.working}
					onChange={(event) =>
						void props.onChangeProfile(event.currentTarget.value)
					}
				>
					<For each={props.profiles}>
						{(profile) => <option value={profile.id}>{profile.name}</option>}
					</For>
				</select>
			</div>
			<div class={styles.sessionSidebarBody}>
				<h2 id="sessions-heading">Sessions</h2>
				<button
					type="button"
					class={styles.sessionStart}
					aria-label={startLabel()}
					disabled={!canStart()}
					onClick={() => {
						if (canStart()) void props.onStartDraft();
					}}
				>
					<svg
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						stroke-width="1.65"
						stroke-linecap="round"
						aria-hidden="true"
					>
						<path d="M12 5v14M5 12h14" />
					</svg>
					<span aria-hidden="true">New</span>
				</button>
				<ul class={[selection.profileList, styles.sessions]}>
					<For each={props.sessions} fallback={<li>No sessions</li>}>
						{(item) => (
							<li>
								<button
									type="button"
									class={selection.profileItem}
									aria-current={
										props.selectedSession === item.sessionId
											? "true"
											: undefined
									}
									disabled={!props.connected || props.working}
									onClick={() => void props.onOpen(item.sessionId)}
								>
									{item.name || item.sessionId}
									{item.busy ? " (running)" : ""}
								</button>
							</li>
						)}
					</For>
				</ul>
			</div>
		</aside>
	);
}
