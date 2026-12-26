import { Show } from "solid-js";
import ActivityIcon from "./ActivityIcon";
import transcript from "./Transcript.module.css";
import styles from "./TranscriptActivity.module.css";

export default function ThinkingBlock(props: { text?: string }) {
	return (
		<Show
			when={props.text?.trim()}
			fallback={
				<p class={styles.activityRow}>
					<ActivityIcon kind="brain" />
					<span>
						Thinking <span class={styles.thinkingNoSummary}>(no summary)</span>
					</span>
				</p>
			}
		>
			<details class={styles.activityDisclosure}>
				<summary class={styles.activityRow}>
					<ActivityIcon kind="brain" />
					<span>Thinking</span>
					<ActivityIcon kind="chevron" />
				</summary>
				<div
					class={[
						styles.activityDetail,
						transcript.responseText,
						styles.thinkingSummary,
					]}
				>
					{props.text}
				</div>
			</details>
		</Show>
	);
}
