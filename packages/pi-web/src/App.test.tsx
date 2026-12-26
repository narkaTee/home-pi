import { fireEvent, screen, waitFor, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, test, vi } from "vitest";
import { cleanUpWebTests, renderApp } from "./test-utils/render-app";

cleanUpWebTests();

test("opens settings directly from its hash route", async () => {
	renderApp("#/settings");
	expect(await screen.findByLabelText("Name")).toHaveValue("Default");
	expect(window.location.hash).toBe("#/settings");
});

test("marks only the current hash route in the navigation", async () => {
	renderApp();
	const nav = within(screen.getByRole("navigation", { name: "Pages" }));
	const conversation = nav.getByRole("link", { name: "Conversation" });
	const settings = await nav.findByRole("link", { name: "Settings" });
	expect(nav.getByRole("link", { current: "page" })).toBe(conversation);

	fireEvent.click(settings);
	await screen.findByLabelText("Name");
	expect(nav.getByRole("link", { current: "page" })).toBe(settings);
	expect(conversation).not.toHaveAttribute("aria-current", "page");
});

test("keeps the selected session and draft across routes on one connection", async () => {
	const { sockets } = renderApp();
	const button = await screen.findByRole("button", { name: "New session" });
	await waitFor(() => expect(button).toBeEnabled());
	sockets[0].event("session_created", "default", "existing");
	fireEvent.click(await screen.findByRole("button", { name: "existing" }));
	await screen.findByText("Saved history");
	const prompt = await screen.findByLabelText("Message");
	fireEvent.input(prompt, { target: { value: "Draft" } });
	flush();
	fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
	await screen.findByLabelText("Name");
	fireEvent.click(screen.getByRole("link", { name: "Conversation" }));
	expect(await screen.findByLabelText("Message")).toHaveValue("Draft");
	expect(screen.getByText("Saved history")).toBeInTheDocument();
	expect(sockets).toHaveLength(1);
});

test("route navigation guards unsaved settings", async () => {
	renderApp();
	const link = await screen.findByRole("link", { name: "Settings" });
	expect(link).toHaveAttribute("href", "#/settings");
	fireEvent.click(link);
	const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
	expect(window.location.hash).toBe("#/settings");
	fireEvent.input(name, { target: { value: "Unsaved" } });
	flush();
	const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
	fireEvent.click(screen.getByRole("link", { name: "Conversation" }));
	flush();
	await waitFor(() => expect(confirm).toHaveBeenCalled());
	expect(window.location.hash).toBe("#/settings");
	expect(name.value).toBe("Unsaved");
	confirm.mockReturnValue(true);
	fireEvent.click(screen.getByRole("link", { name: "Conversation" }));
	await screen.findByLabelText("Profile");
	expect(window.location.hash).toBe("#/");
});

test("reports missing editor access and leaves the conversation available", async () => {
	renderApp("#/", { editorAllowed: false });
	await screen.findByText(/Configuration is unavailable: Forbidden/);
	expect(
		screen.queryByRole("link", { name: "Settings" }),
	).not.toBeInTheDocument();
	expect(
		await screen.findByRole("heading", { name: "Conversation" }),
	).toBeInTheDocument();
});
