import styles from "./TranscriptActivity.module.css";

const paths = {
	brain:
		"M12 5a3 3 0 0 0-5.8-1A3.5 3.5 0 0 0 4 9.5a3.5 3.5 0 0 0 .7 6.1A3.8 3.8 0 0 0 12 18V5Zm0 0a3 3 0 0 1 5.8-1A3.5 3.5 0 0 1 20 9.5a3.5 3.5 0 0 1-.7 6.1A3.8 3.8 0 0 1 12 18M6.2 4A4 4 0 0 0 8 8m9.8-4A4 4 0 0 1 16 8m-11.3 7.6A4 4 0 0 1 8 13m11.3 2.6A4 4 0 0 0 16 13",
	wrench:
		"M21 7a5 5 0 0 1-6.7 4.7l-8.1 8.1a2.1 2.1 0 0 1-3-3l8.1-8.1A5 5 0 0 1 16 2h.8l-3.1 3.1 1 3.2 3.2 1L21 6.2V7Z",
	chevron: "m9 6 6 6-6 6",
};

export default function ActivityIcon(props: { kind: keyof typeof paths }) {
	return (
		<svg
			class={[
				styles.activityIcon,
				{ [styles.activityChevron]: props.kind === "chevron" },
			]}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="1.65"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<path d={paths[props.kind]} />
		</svg>
	);
}
