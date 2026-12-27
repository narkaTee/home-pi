import { fireEvent, render, screen } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, test, vi } from "vitest";
import { reply } from "../../../test-utils/app-api";
import { cleanUpWebTests } from "../../../test-utils/render-app";
import ToolBridge from "./ToolBridge";

cleanUpWebTests();

test.each([true, false])(
	"retrieves the token only on demand with clipboard available: %s",
	async (clipboardAvailable) => {
		const writeText = vi.fn(async () => {
			if (!clipboardAvailable) throw new Error("Clipboard unavailable");
		});
		vi.spyOn(window, "navigator", "get").mockReturnValue(
			Object.assign(Object.create(window.navigator), {
				clipboard: { writeText },
			}),
		);
		const fetch = vi.fn().mockResolvedValue(reply({ token: "secret" }));
		vi.stubGlobal("fetch", fetch);
		render(() => <ToolBridge />);
		expect(fetch).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: "Copy token" }));
		if (clipboardAvailable) {
			expect(await screen.findByText("Token copied.")).toBeVisible();
			expect(screen.queryByLabelText("Tool bridge token")).toBeNull();
		} else {
			const field = await screen.findByLabelText("Tool bridge token");
			expect(field).toHaveValue("secret");
			fireEvent.click(screen.getByRole("button", { name: "Hide token" }));
			flush();
			expect(screen.queryByLabelText("Tool bridge token")).toBeNull();
		}
		expect(fetch).toHaveBeenCalledExactlyOnceWith("api/setting/bridge-token", {
			method: "POST",
		});
		expect(writeText).toHaveBeenCalledWith("secret");
	},
);

test("does not copy an invalid token response", async () => {
	const fetch = vi.fn().mockResolvedValue(reply({ token: 123 }));
	vi.stubGlobal("fetch", fetch);
	render(() => <ToolBridge />);
	fireEvent.click(screen.getByRole("button", { name: "Copy token" }));
	expect(
		await screen.findByText("Could not retrieve the tool bridge token."),
	).toBeVisible();
	expect(screen.queryByLabelText("Tool bridge token")).toBeNull();
});

test("rotates the tool bridge token only after confirmation", async () => {
	const confirm = vi
		.spyOn(window, "confirm")
		.mockReturnValueOnce(false)
		.mockReturnValueOnce(true);
	const fetch = vi.fn().mockResolvedValue(reply({ rotated: true }));
	vi.stubGlobal("fetch", fetch);
	render(() => <ToolBridge />);
	const button = screen.getByRole("button", { name: "Rotate token" });

	fireEvent.click(button);
	expect(fetch).not.toHaveBeenCalled();

	fireEvent.click(button);
	expect(confirm).toHaveBeenLastCalledWith(
		expect.stringContaining("Existing connections will stay open"),
	);
	expect(
		await screen.findByText("Token rotated. Copy the new token to consumers."),
	).toBeVisible();
	expect(fetch).toHaveBeenCalledExactlyOnceWith("api/setting/bridge-token", {
		method: "PUT",
	});
});
