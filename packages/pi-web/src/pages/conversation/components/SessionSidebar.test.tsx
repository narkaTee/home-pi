import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import SessionSidebar from "./SessionSidebar";

afterEach(cleanup);

function setup(overrides: Partial<Parameters<typeof SessionSidebar>[0]> = {}) {
	const onChangeProfile = vi.fn();
	const onOpen = vi.fn();
	const onStartDraft = vi.fn();
	render(() => (
		<SessionSidebar
			profiles={[
				{ id: "default", name: "Default" },
				{ id: "image", name: "Image" },
			]}
			profile="default"
			sessions={[
				{
					profileId: "default",
					sessionId: "active",
					name: "Active chat",
					busy: true,
				},
				{ profileId: "default", sessionId: "other", busy: false },
			]}
			selectedSession="active"
			connected
			working={false}
			chatEnabled
			imageEnabled={false}
			onChangeProfile={onChangeProfile}
			onOpen={onOpen}
			onStartDraft={onStartDraft}
			{...overrides}
		/>
	));
	return { onChangeProfile, onOpen, onStartDraft };
}

test("shows the selected and running session and forwards selection", () => {
	const { onChangeProfile, onOpen } = setup();
	expect(
		screen.getByRole("button", { name: "Active chat (running)" }),
	).toHaveAttribute("aria-current", "true");
	fireEvent.change(screen.getByLabelText("Profile"), {
		target: { value: "image" },
	});
	fireEvent.click(screen.getByRole("button", { name: "other" }));
	expect(onChangeProfile).toHaveBeenCalledExactlyOnceWith("image");
	expect(onOpen).toHaveBeenCalledExactlyOnceWith("other");
});

test("shows an empty session list and allows starting a chat", () => {
	const { onStartDraft } = setup({ sessions: [] });
	expect(screen.getByText("No sessions")).toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "New session" }));
	expect(onStartDraft).toHaveBeenCalledOnce();
});

test("offers a new image instead of a chat session for an image profile", () => {
	const { onStartDraft } = setup({ chatEnabled: false, imageEnabled: true });
	expect(
		screen.queryByRole("button", { name: "New session" }),
	).not.toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "New image" }));
	expect(onStartDraft).toHaveBeenCalledOnce();
});

test.for([
	{ scenario: "disconnected", connected: false, working: false },
	{ scenario: "working", connected: true, working: true },
])("disables session actions while $scenario", ({ connected, working }) => {
	setup({ connected, working });
	expect(screen.getByLabelText("Profile")).toBeDisabled();
	expect(screen.getByRole("button", { name: "other" })).toBeDisabled();
	expect(screen.getByRole("button", { name: "New session" })).toBeDisabled();
});

test("keeps one New action between the profile picker and session list", () => {
	const [mode, setMode] = createSignal<"chat" | "loading" | "image">("chat");
	const { onStartDraft } = setup({
		get chatEnabled() {
			return mode() === "chat";
		},
		get imageEnabled() {
			return mode() === "image";
		},
	});
	const button = screen.getByRole("button", { name: "New session" });
	const profile = screen.getByLabelText("Profile");
	const heading = screen.getByRole("heading", { name: "Sessions" });
	const sessions = screen.getByRole("list");
	for (const [before, after] of [
		[profile, heading],
		[heading, button],
		[button, sessions],
	]) {
		expect(
			before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	}
	expect(button).toHaveTextContent(/^New$/);
	setMode("loading");
	flush();
	expect(screen.getByRole("button", { name: "New session" })).toBe(button);
	expect(button).toBeDisabled();
	setMode("image");
	flush();
	expect(screen.getByRole("button", { name: "New image" })).toBe(button);
	expect(button).toHaveTextContent(/^New$/);
	expect(button).toBeEnabled();
	fireEvent.click(button);
	expect(onStartDraft).toHaveBeenCalledOnce();
});

test("opens the image prompt even when no session is selected", () => {
	const { onStartDraft } = setup({
		selectedSession: undefined,
		chatEnabled: false,
		imageEnabled: true,
	});
	const button = screen.getByRole("button", { name: "New image" });
	expect(button).toBeEnabled();
	fireEvent.click(button);
	expect(onStartDraft).toHaveBeenCalledOnce();
});
