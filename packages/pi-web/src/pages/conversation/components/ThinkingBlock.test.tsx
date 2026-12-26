import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, test } from "vitest";
import ThinkingBlock from "./ThinkingBlock";

afterEach(cleanup);

test.each([undefined, "", "  "])(
	"marks thinking without a summary as non-expandable (%j)",
	(text) => {
		const { container } = render(() => <ThinkingBlock text={text} />);
		const row = screen
			.getByText("Thinking", { exact: true })
			.closest(".activity-row");
		expect(row).not.toBeNull();
		expect(row).toHaveTextContent("Thinking (no summary)");
		expect(row?.querySelector(".activity-icon")).toHaveAttribute(
			"aria-hidden",
			"true",
		);
		expect(row?.querySelector(".activity-chevron")).toBeNull();
		expect(container.querySelector("details")).toBeNull();
	},
);

test("keeps a populated thinking summary expandable", () => {
	render(() => <ThinkingBlock text="Clarifying the light inquiry" />);
	const disclosure = screen.getByText("Thinking").closest("details");
	expect(disclosure).not.toHaveAttribute("open");
	expect(
		disclosure?.querySelector("summary .activity-chevron"),
	).toHaveAttribute("aria-hidden", "true");
	expect(disclosure).toHaveTextContent("Clarifying the light inquiry");
});
