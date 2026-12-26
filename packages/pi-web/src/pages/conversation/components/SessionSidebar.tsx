import { For, Show } from "solid-js";
import type { Profile } from "../../../api";
import type { SessionSummary } from "../../../session-client";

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
	onCreate: () => void;
	onNewImage: () => void;
	onOpen: (id: string) => void;
}) {
	return (
		<aside class="panel sidebar" aria-label="Sessions">
			<div class="list-heading">
				<h3>Sessions</h3>
				<Show when={props.chatEnabled}>
					<button
						type="button"
						class="secondary"
						disabled={!props.connected || props.working}
						onClick={props.onCreate}
					>
						New session
					</button>
				</Show>
				<Show when={props.imageEnabled && props.selectedSession}>
					<button
						type="button"
						class="secondary"
						disabled={!props.connected || props.working}
						onClick={props.onNewImage}
					>
						New image
					</button>
				</Show>
			</div>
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
									props.selectedSession === item.sessionId ? "true" : undefined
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
		</aside>
	);
}
