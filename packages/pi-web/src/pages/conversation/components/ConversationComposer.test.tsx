import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, test, vi } from "vitest";
import ConversationComposer from "./ConversationComposer";

afterEach(cleanup);

function setup(
	overrides: Partial<Parameters<typeof ConversationComposer>[0]> = {},
) {
	const onSend = vi.fn();
	const onStop = vi.fn();
	const onGenerate = vi.fn();
	render(() => (
		<ConversationComposer
			session="chat"
			readOnly={false}
			chatEnabled
			imageEnabled={false}
			imageInput={false}
			connected
			working={false}
			busy={false}
			value="Describe it"
			images={[]}
			onInput={vi.fn()}
			onAddImages={vi.fn()}
			onRemoveImage={vi.fn()}
			onDelete={vi.fn()}
			onGenerate={onGenerate}
			onSend={onSend}
			onStop={onStop}
			{...overrides}
		/>
	));
	return { onSend, onStop, onGenerate };
}

test("submits a chat prompt with Enter", () => {
	const { onSend } = setup();
	fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter" });
	expect(onSend).toHaveBeenCalledOnce();
});

test("offers Stop while a turn is busy and disables conflicting actions", () => {
	const { onStop } = setup({ busy: true });
	expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
	expect(screen.getByRole("button", { name: "Delete session" })).toBeDisabled();
	fireEvent.click(screen.getByRole("button", { name: "Stop" }));
	expect(onStop).toHaveBeenCalledOnce();
});

test("makes saved image history view only even when the profile supports chat", () => {
	setup({ readOnly: true });
	expect(
		screen.getByText("Image task history is view only."),
	).toBeInTheDocument();
	expect(screen.queryByLabelText("Message")).not.toBeInTheDocument();
	expect(screen.getByRole("button", { name: "Delete session" })).toBeEnabled();
});

test.for([true, false])(
	"image composer accepts references when imageInput is %s",
	(imageInput) => {
		const { onGenerate } = setup({
			session: undefined,
			chatEnabled: false,
			imageEnabled: true,
			imageInput,
		});
		const attachments = screen.queryByRole("button", { name: "Attach images" });
		if (imageInput) expect(attachments).toBeEnabled();
		else expect(attachments).not.toBeInTheDocument();
		fireEvent.keyDown(screen.getByLabelText("Image prompt"), { key: "Enter" });
		expect(onGenerate).toHaveBeenCalledOnce();
	},
);

test("does not render a composer when the profile has neither capability", () => {
	setup({ session: undefined, chatEnabled: false });
	expect(screen.queryByLabelText("Message")).not.toBeInTheDocument();
	expect(screen.queryByLabelText("Image prompt")).not.toBeInTheDocument();
});

test("shows a blank conversation composer without saved session actions", () => {
	setup({ session: undefined, value: "" });
	expect(
		screen.getByRole("heading", { name: "Start a new conversation" }),
	).toBeVisible();
	expect(screen.getByLabelText("Message")).toHaveValue("");
	expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
	expect(
		screen.queryByRole("button", { name: "Delete session" }),
	).not.toBeInTheDocument();
});
