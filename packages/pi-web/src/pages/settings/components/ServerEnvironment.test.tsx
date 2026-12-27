import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "../../../api";
import ServerEnvironment from "./ServerEnvironment";

vi.mock("../../../api", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../../api")>()),
	api: vi.fn(),
}));

afterEach(() => {
	cleanup();
	vi.resetAllMocks();
	vi.restoreAllMocks();
});

test("lists names in a table and replaces a variable using a masked input", async () => {
	vi.mocked(api)
		.mockResolvedValueOnce({ names: ["BRAVE_SEARCH_API_KEY"] })
		.mockResolvedValueOnce({ saved: true })
		.mockResolvedValueOnce({ names: ["BRAVE_SEARCH_API_KEY"] });
	render(() => <ServerEnvironment />);
	const table = within(
		screen.getByRole("table", { name: "Saved environment variables" }),
	);
	expect(table.getByRole("columnheader", { name: "Variable" })).toBeVisible();
	expect(
		await table.findByRole("rowheader", { name: "BRAVE_SEARCH_API_KEY" }),
	).toBeVisible();
	expect(
		table.getByRole("button", { name: "Delete BRAVE_SEARCH_API_KEY" }),
	).toHaveClass("danger");
	fireEvent.click(
		table.getByRole("button", { name: "Replace BRAVE_SEARCH_API_KEY" }),
	);
	flush();
	expect(screen.getByLabelText("Variable name")).toHaveValue(
		"BRAVE_SEARCH_API_KEY",
	);
	const value = screen.getByLabelText("Value");
	expect(value).toHaveAttribute("type", "password");
	expect(value).toHaveFocus();
	fireEvent.input(value, { target: { value: "new-secret" } });
	flush();
	fireEvent.submit(
		screen.getByRole("form", { name: "Add or replace a variable" }),
	);
	await screen.findByText("Saved. The process environment has been updated.");
	expect(api).toHaveBeenCalledWith(
		"api/environment/BRAVE_SEARCH_API_KEY",
		expect.objectContaining({ method: "PUT", body: '{"value":"new-secret"}' }),
	);
	expect(value).toHaveValue("");
});

test("shows a saved variable even when the list refresh fails", async () => {
	vi.mocked(api)
		.mockResolvedValueOnce({ names: ["OTHER"] })
		.mockResolvedValueOnce({ saved: true })
		.mockRejectedValueOnce(new Error("Refresh failed"));
	render(() => <ServerEnvironment />);
	await screen.findByRole("rowheader", { name: "OTHER" });
	fireEvent.input(screen.getByLabelText("Variable name"), {
		target: { value: "NEW_KEY" },
	});
	fireEvent.input(screen.getByLabelText("Value"), {
		target: { value: "secret" },
	});
	flush();
	fireEvent.submit(
		screen.getByRole("form", { name: "Add or replace a variable" }),
	);
	expect(
		await screen.findByText(
			"Saved. The process environment has been updated. Could not refresh the variable list: Refresh failed",
		),
	).not.toHaveClass("error");
	expect(screen.getByRole("rowheader", { name: "NEW_KEY" })).toBeVisible();
	expect(screen.getByRole("rowheader", { name: "OTHER" })).toBeVisible();
});

test("distinguishes a failed delete from a failed refresh after a successful retry", async () => {
	vi.spyOn(window, "confirm").mockReturnValue(true);
	vi.mocked(api)
		.mockResolvedValueOnce({ names: ["KEY"] })
		.mockRejectedValueOnce(new Error("Delete failed"))
		.mockResolvedValueOnce({ deleted: true })
		.mockRejectedValueOnce(new Error("Refresh failed"));
	render(() => <ServerEnvironment />);
	const button = await screen.findByRole("button", { name: "Delete KEY" });
	fireEvent.click(button);
	expect(await screen.findByText("Delete failed")).toHaveClass("error");
	fireEvent.click(button);
	expect(
		await screen.findByText(
			"Deleted. The process environment has been updated. Could not refresh the variable list: Refresh failed",
		),
	).not.toHaveClass("error");
	expect(screen.getByText("No variables saved.")).toBeVisible();
});
