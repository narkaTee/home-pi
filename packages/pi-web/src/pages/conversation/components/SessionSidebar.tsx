import { For } from "solid-js";
import type { Profile } from "../../../api";
import type { SessionSummary } from "../../../session-client";

export default function SessionSidebar(props: {
	profiles: Profile[];
	profile: string;
	sessions: SessionSummary[];
	selectedSession?: string;
	connected: boolean;
	working: boolean;
	readOnly: boolean;
	chatEnabled: boolean;
	imageEnabled: boolean;
	onChangeProfile: (id: string) => void;
	onCreate: () => void;
	onNewImage: () => void;
	onOpen: (id: string) => void;
}) {
	const startLabel = () => (props.imageEnabled ? "New image" : "New session");
	const canStart = () =>
		props.connected &&
		!props.working &&
		!props.readOnly &&
		(props.imageEnabled ? Boolean(props.selectedSession) : props.chatEnabled);
	return (
		<aside class="panel sidebar session-sidebar" aria-label="Sessions">
			<header class="list-heading session-sidebar-heading">
				<h3>Sessions</h3>
				<button
					type="button"
					class="secondary session-start"
					aria-label={startLabel()}
					disabled={!canStart()}
					onClick={() => {
						if (canStart())
							void (props.imageEnabled ? props.onNewImage() : props.onCreate());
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
					<span class="session-start-label" aria-hidden="true">
						<span data-active={props.imageEnabled ? undefined : ""}>
							New session
						</span>
						<span data-active={props.imageEnabled ? "" : undefined}>
							New image
						</span>
					</span>
				</button>
			</header>
			<div class="session-sidebar-body">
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
				<ul class="profile-list">
					<For each={props.sessions} fallback={<li>No sessions</li>}>
						{(item) => (
							<li>
								<button
									type="button"
									class="profile-item"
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
