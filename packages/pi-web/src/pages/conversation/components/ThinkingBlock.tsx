import { Show } from "solid-js";
import ActivityIcon from "./ActivityIcon";

export default function ThinkingBlock(props: { text?: string }) {
	return (
		<Show
			when={props.text?.trim()}
			fallback={
				<p class="activity-row">
					<ActivityIcon kind="brain" />
					<span>
						Thinking <span class="thinking-no-summary">(no summary)</span>
					</span>
				</p>
			}
		>
			<details class="activity-disclosure">
				<summary class="activity-row">
					<ActivityIcon kind="brain" />
					<span>Thinking</span>
					<ActivityIcon kind="chevron" />
				</summary>
				<div class="activity-detail response-text thinking-summary">
					{props.text}
				</div>
			</details>
		</Show>
	);
}
