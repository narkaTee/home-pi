import { cleanup, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, test } from "vitest";
import ConversationStatus, {
	type ConversationStatusKind,
} from "./ConversationStatus";

afterEach(cleanup);

test("updates one live region while keeping the same reserved status copy", () => {
	const [kind, setKind] = createSignal<ConversationStatusKind>("connecting");
	const { container } = render(() => <ConversationStatus kind={kind()} />);
	const status = screen.getByRole("status");
	const sizer = container.querySelector(".conversation-status-sizer");
	expect(sizer).toHaveAttribute("aria-hidden", "true");
	expect(sizer).toHaveTextContent(
		"Profile model unavailable. Select another profile or check Settings.",
	);
	expect(status).toHaveTextContent("Connecting to Pi…");
	expect(status).toHaveAttribute("data-tone", "info");

	setKind("modelUnavailable");
	flush();
	expect(screen.getByRole("status")).toBe(status);
	expect(status).toHaveTextContent("Profile model unavailable.");
	expect(status).toHaveAttribute("data-tone", "warning");

	setKind("idle");
	flush();
	expect(container.querySelector(".conversation-status-sizer")).toBe(sizer);
	expect(status).toHaveTextContent(
		"Start a session or pick up an earlier conversation.",
	);
});
