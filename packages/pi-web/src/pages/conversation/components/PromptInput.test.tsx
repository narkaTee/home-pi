import { cleanup, fireEvent, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, test, vi } from "vitest";
import PromptInput from "./PromptInput";

afterEach(cleanup);

function setup(disabled = false) {
	const submit = vi.fn();
	render(() => (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				submit();
			}}
		>
			<PromptInput
				id="message"
				label="Message"
				placeholder="Write a message"
				value="Hello"
				onInput={vi.fn()}
			/>
			<button type="submit" disabled={disabled}>
				Send
			</button>
		</form>
	));
	return { field: screen.getByRole("textbox", { name: "Message" }), submit };
}

test("Enter prevents a newline and submits through the button", () => {
	const { field, submit } = setup();
	expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
	expect(submit).toHaveBeenCalledOnce();
});

test.for([{ shiftKey: true }, { isComposing: true }])(
	"leaves modified or composing Enter to the browser: %j",
	(options) => {
		const { field, submit } = setup();
		expect(fireEvent.keyDown(field, { key: "Enter", ...options })).toBe(true);
		expect(submit).not.toHaveBeenCalled();
	},
);

test("holding Enter does not submit again", () => {
	const { field, submit } = setup();
	fireEvent.keyDown(field, { key: "Enter", repeat: true });
	expect(submit).not.toHaveBeenCalled();
});

test("Enter does not bypass a disabled submit button", () => {
	const { field, submit } = setup(true);
	fireEvent.keyDown(field, { key: "Enter" });
	expect(submit).not.toHaveBeenCalled();
});
