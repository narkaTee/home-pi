import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import ThinkingBlock from "./ThinkingBlock";
import styles from "./TranscriptActivity.module.css";

afterEach(cleanup);

test.each([undefined, "", "  "])(
	"marks thinking without a summary as non-expandable (%j)",
	(text) => {
		const { container } = render(() => <ThinkingBlock text={text} />);
		const row = screen
			.getByText("Thinking", { exact: true })
			.closest(`.${styles.activityRow}`);
		expect(row).not.toBeNull();
		expect(row).toHaveTextContent("Thinking (no summary)");
		expect(row?.querySelector(`.${styles.activityIcon}`)).toHaveAttribute(
			"aria-hidden",
			"true",
		);
		expect(row?.querySelector(`.${styles.activityChevron}`)).toBeNull();
		expect(container.querySelector("details")).toBeNull();
	},
);

test("keeps a populated thinking summary expandable", () => {
	render(() => <ThinkingBlock text="Clarifying the light inquiry" />);
	const disclosure = screen.getByText("Thinking").closest("details");
	expect(disclosure).not.toHaveAttribute("open");
	expect(
		disclosure?.querySelector(`summary .${styles.activityChevron}`),
	).toHaveAttribute("aria-hidden", "true");
	expect(disclosure).toHaveTextContent("Clarifying the light inquiry");
});
