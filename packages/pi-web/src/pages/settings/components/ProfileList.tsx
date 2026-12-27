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
		<aside class="panel" aria-labelledby="profiles-list-heading">
			<header class={styles.listHeading}>
				<h2 id="profiles-list-heading">Profiles</h2>
			</header>
			<div class={styles.listBody}>
				<button
					type="button"
					class={["secondary", styles.newProfile]}
					aria-label="New profile"
					disabled={props.busy}
					onClick={() => props.onCreate()}
				>
					<span aria-hidden="true">+</span> New
				</button>
				<ul class={[selection.profileList, styles.profiles]}>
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
			</div>
		</aside>
	);
}
