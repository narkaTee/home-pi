import { For } from "solid-js";
import type { Profile } from "../../../api";
import selection from "../../../styles/SelectionList.module.css";
import styles from "./ProfileList.module.css";

export default function ProfileList(props: {
	profiles: Profile[];
	selectedId: string | null;
	busy: boolean;
	onCreate: () => void;
	onSelect: (id: string) => void;
}) {
	return (
		<aside class={["panel", styles.sidebar]} aria-label="Profiles">
			<div class={styles.listHeading}>
				<h3>Profiles</h3>
				<button
					type="button"
					class="secondary"
					disabled={props.busy}
					onClick={() => props.onCreate()}
				>
					New
				</button>
			</div>
			<ul class={selection.profileList}>
				<For each={props.profiles}>
					{(profile) => (
						<li>
							<button
								type="button"
								class={selection.profileItem}
								aria-current={
									profile.id === props.selectedId ? "true" : undefined
								}
								disabled={props.busy}
								onClick={() => props.onSelect(profile.id)}
							>
								{profile.name}
							</button>
						</li>
					)}
				</For>
			</ul>
		</aside>
	);
}
