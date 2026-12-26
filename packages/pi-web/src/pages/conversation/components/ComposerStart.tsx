import styles from "./ConversationComposer.module.css";
export default function ComposerStart(props: { image: boolean }) {
	return (
		<header class={styles.composerStart}>
			<span class={styles.composerStartIcon}>
				<svg
					aria-hidden="true"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="1.65"
					stroke-linecap="round"
					stroke-linejoin="round"
				>
					<path
						d={
							props.image
								? "M4 4h16v16H4zM4 17l5-5 4 4 3-3 4 4M15 8h.01"
								: "M20 11a7 7 0 0 1-7 7H5l2-3a7 7 0 1 1 13-4Z"
						}
					/>
				</svg>
			</span>
			<h2>{props.image ? "Create a new image" : "Start a new conversation"}</h2>
		</header>
	);
}
