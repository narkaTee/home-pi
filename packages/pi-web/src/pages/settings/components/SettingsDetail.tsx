import { For, type ParentProps, Show } from "solid-js";
import tabs from "../SettingsTabs.module.css";
import styles from "./SettingsDetail.module.css";

export default function SettingsDetail<View extends string>(
	props: ParentProps<{
		headingId: string;
		title: string;
		eyebrow: string;
		description?: string;
		viewsLabel: string;
		views: readonly { id: View; label: string; controls: string }[];
		activeView: View;
		disabled?: boolean;
		onViewChange?: (view: View) => void;
	}>,
) {
	return (
		<div class={styles.panelStack}>
			<section class="panel" aria-labelledby={props.headingId}>
				<header class="panel-heading">
					<div>
						<p class={styles.eyebrow}>{props.eyebrow}</p>
						<h2 id={props.headingId}>{props.title}</h2>
						<Show when={props.description}>
							<p class="muted">{props.description}</p>
						</Show>
					</div>
				</header>
				<fieldset
					class={[tabs.viewTabs, tabs.panelTabs]}
					aria-label={props.viewsLabel}
				>
					<For each={props.views}>
						{(view) => (
							<button
								type="button"
								aria-pressed={props.activeView === view.id ? "true" : "false"}
								aria-controls={view.controls}
								disabled={props.disabled}
								onClick={() => {
									if (props.activeView !== view.id)
										props.onViewChange?.(view.id);
								}}
							>
								{view.label}
							</button>
						)}
					</For>
				</fieldset>
			</section>
			{props.children}
		</div>
	);
}
