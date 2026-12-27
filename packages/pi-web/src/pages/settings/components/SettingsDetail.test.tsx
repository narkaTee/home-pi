import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import SettingsDetail from "./SettingsDetail";

afterEach(cleanup);

const views = [
	{ id: "first", label: "First", controls: "first-editor" },
	{ id: "second", label: "Second", controls: "second-editor" },
] as const;

test("renders caller content and reflects the selected and disabled views", () => {
	const [activeView, setActiveView] = createSignal<"first" | "second">("first");
	const [busy, setBusy] = createSignal(false);
	const onViewChange = vi.fn((id: "first" | "second") => setActiveView(id));
	render(() => (
		<SettingsDetail
			headingId="test-heading"
			title="Test settings"
			eyebrow="Shared"
			viewsLabel="Test views"
			views={views}
			activeView={activeView()}
			disabled={busy()}
			onViewChange={onViewChange}
		>
			<div id="second-editor">Editor content</div>
		</SettingsDetail>
	));
	const header = within(screen.getByRole("region", { name: "Test settings" }));
	const submenu = within(header.getByRole("group", { name: "Test views" }));
	const first = submenu.getByRole("button", { name: "First", pressed: true });
	const second = submenu.getByRole("button", {
		name: "Second",
		pressed: false,
	});
	expect(second).toHaveAttribute(
		"aria-controls",
		screen.getByText("Editor content").id,
	);
	fireEvent.click(first);
	expect(onViewChange).not.toHaveBeenCalled();
	fireEvent.click(second);
	flush();
	expect(onViewChange).toHaveBeenCalledWith("second");
	expect(second).toHaveAttribute("aria-pressed", "true");
	setBusy(true);
	flush();
	expect(first).toBeDisabled();
	expect(second).toBeDisabled();
});
