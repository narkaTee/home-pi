import { cleanup, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ConversationStatus, {
	type ConversationStatusKind,
} from "./ConversationStatus";
import styles from "./ConversationStatus.module.css";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

function advance(ms: number) {
	vi.advanceTimersByTime(ms);
	flush();
}

function setup(initial: ConversationStatusKind) {
	const [kind, setKind] = createSignal(initial);
	const { container } = render(() => <ConversationStatus kind={kind()} />);
	return {
		container,
		status: screen.getByRole("status"),
		change(next: ConversationStatusKind) {
			setKind(next);
			flush();
		},
	};
}

test("skips short background progress messages", () => {
	const { status, change } = setup("idle");
	change("compacting");
	advance(50);
	change("idle");
	advance(600);
	expect(status).toHaveTextContent(
		"Start a session or pick up an earlier conversation.",
	);
});

test("keeps visible progress readable and drops statuses that finish while waiting", () => {
	const { status, change } = setup("connecting");
	advance(150);
	expect(status).toHaveTextContent("Connecting to Pi…");
	change("retrying");
	advance(100);
	change("idle");
	advance(380);
	expect(status).toHaveTextContent("Connecting to Pi…");
	advance(30);
	expect(status).toHaveTextContent(
		"Start a session or pick up an earlier conversation.",
	);
});

test("shows even a brief capability check immediately and holds it until readable", () => {
	const { status, change } = setup("connecting");
	advance(150);
	change("checkingModel");
	expect(status).toHaveTextContent("Checking profile capabilities…");
	advance(20);
	change("idle");
	advance(479);
	expect(status).toHaveTextContent("Checking profile capabilities…");
	advance(1);
	expect(status).toHaveTextContent(
		"Start a session or pick up an earlier conversation.",
	);
});

test("shows warnings immediately without replacing the live region or its sizing copy", () => {
	const { container, status, change } = setup("connecting");
	const sizer = container.querySelector(`.${styles.conversationStatusSizer}`);
	expect(sizer).toHaveAttribute("aria-hidden", "true");
	expect(sizer).toHaveTextContent(
		"Profile model unavailable. Select another profile or check Settings.",
	);
	advance(150);
	change("modelUnavailable");
	expect(screen.getByRole("status")).toBe(status);
	expect(status).toHaveTextContent("Profile model unavailable.");
	expect(status).toHaveAttribute("data-tone", "warning");
	change("idle");
	advance(100);
	expect(status).toHaveTextContent("Profile model unavailable.");
	advance(500);
	expect(container.querySelector(`.${styles.conversationStatusSizer}`)).toBe(
		sizer,
	);
	expect(status).toHaveTextContent(
		"Start a session or pick up an earlier conversation.",
	);
});
