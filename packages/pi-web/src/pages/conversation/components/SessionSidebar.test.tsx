import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import SessionSidebar from "./SessionSidebar";

afterEach(cleanup);

function setup(overrides: Partial<Parameters<typeof SessionSidebar>[0]> = {}) {
	const onChangeProfile = vi.fn();
	const onOpen = vi.fn();
	const onCreate = vi.fn();
	const onNewImage = vi.fn();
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
			readOnly={false}
			chatEnabled
			imageEnabled={false}
			onChangeProfile={onChangeProfile}
			onOpen={onOpen}
			onCreate={onCreate}
			onNewImage={onNewImage}
			{...overrides}
		/>
	));
	return { onChangeProfile, onOpen, onCreate, onNewImage };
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
	const { onCreate } = setup({ sessions: [] });
	expect(screen.getByText("No sessions")).toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "New session" }));
	expect(onCreate).toHaveBeenCalledOnce();
});

test("offers a new image instead of a chat session for an image profile", () => {
	const { onNewImage } = setup({ chatEnabled: false, imageEnabled: true });
	expect(
		screen.queryByRole("button", { name: "New session" }),
	).not.toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "New image" }));
	expect(onNewImage).toHaveBeenCalledOnce();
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
	const { onNewImage } = setup({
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
	expect(onNewImage).toHaveBeenCalledOnce();
});

test("disables the action in read-only history without hiding it", () => {
	const { onNewImage } = setup({
		readOnly: true,
		chatEnabled: false,
		imageEnabled: true,
	});
	const button = screen.getByRole("button", { name: "New image" });
	expect(button).toBeDisabled();
	expect(button).toBeVisible();
	fireEvent.click(button);
	expect(onNewImage).not.toHaveBeenCalled();
});
