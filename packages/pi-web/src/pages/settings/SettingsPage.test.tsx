import { fireEvent, screen, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, test, vi } from "vitest";
import { reply } from "../../test-utils/app-api";
import { cleanUpWebTests, renderApp } from "../../test-utils/render-app";

cleanUpWebTests();

test("opens Server settings with Environment selected in its submenu", async () => {
	renderApp("#/settings", {
		respond: (path) => {
			if (path === "api/environment") return reply({ names: [] });
		},
	});
	fireEvent.click(await screen.findByRole("button", { name: "Server" }));
	const header = within(await screen.findByRole("region", { name: "Server" }));
	expect(header.getByRole("heading", { name: "Server" })).toBeVisible();
	const tab = within(
		header.getByRole("group", { name: "Server views" }),
	).getByRole("button", { name: "Environment", pressed: true });
	const panel = screen.getByRole("region", { name: "Environment" });
	expect(tab).toHaveAttribute("aria-controls", panel.id);
	expect(await within(panel).findByText("No variables saved.")).toBeVisible();
});

test("retains unsaved profile edits when switching is cancelled", async () => {
	const { fetch } = renderApp("#/settings");
	const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
	fireEvent.input(name, { target: { value: "Unsaved" } });
	flush();
	const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
	fireEvent.click(screen.getByRole("button", { name: "Test profile" }));
	flush();
	expect(confirm).toHaveBeenCalled();
	expect(name.value).toBe("Unsaved");
	expect(
		fetch.mock.calls.filter(([path]) => path === "api/profiles/test/settings"),
	).toHaveLength(0);
});

test("workspace package install preserves the profile JSON draft and revision", async () => {
	const { fetch } = renderApp("#/settings", {
		respond: (path, init) => {
			if (!path.endsWith("/packages/install")) return;
			return reply({
				packages: [
					{
						source: JSON.parse(String(init?.body)).source,
						scope: "workspace",
						filtered: false,
						installed: true,
					},
				],
			});
		},
	});
	vi.spyOn(window, "confirm").mockReturnValue(true);
	fireEvent.click(await screen.findByRole("button", { name: "JSON" }));
	const json = (await screen.findByLabelText(
		"Pi settings.json",
	)) as HTMLTextAreaElement;
	const draft = json.value.replace('"keep"', '"edited"');
	fireEvent.input(json, { target: { value: draft } });
	fireEvent.click(screen.getByRole("button", { name: "Packages" }));
	flush();
	expect(
		screen.queryByRole("form", { name: "Profile editor" }),
	).not.toBeInTheDocument();
	const source = screen.getByLabelText("Package source");
	fireEvent.input(source, { target: { value: "npm:@example/package" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Install package" }));
	await screen.findByText("npm:@example/package");
	const call = fetch.mock.calls.find(([path]) =>
		path.endsWith("/packages/install"),
	)?.[1];
	expect(JSON.parse(String(call?.body))).toEqual({
		source: "npm:@example/package",
	});
	expect(new Headers(call?.headers).has("If-Match")).toBe(false);
	fireEvent.click(screen.getByRole("button", { name: "Configuration" }));
	flush();
	expect(json.value).toBe(draft);
	const editor = within(screen.getByRole("form", { name: "Profile editor" }));
	fireEvent.click(editor.getByRole("button", { name: "Save" }));
	await screen.findByText("Saved. Changes apply to new sessions.");
	const save = fetch.mock.calls.find(([, init]) => init?.method === "PUT")?.[1];
	expect(new Headers(save?.headers).get("If-Match")).toBe('"initial"');
	expect(JSON.parse(String(save?.body))).toEqual(JSON.parse(draft));
});
