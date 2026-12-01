import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "../App";

const profiles = [
	{ id: "default", name: "Default" },
	{ id: "test", name: "Test profile" },
];
let calls: Array<{ path: string; init?: RequestInit }>;
function reply(value: unknown, status = 200) {
	return new Response(JSON.stringify(value), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}
beforeEach(() => {
	window.location.hash = "#/";
	vi.stubGlobal("scrollTo", vi.fn());
	calls = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(async (path: string, init?: RequestInit) => {
			calls.push({ path, init });
			if (path === "api/editor") return reply({ enabled: true });
			if (path === "api/profiles") return reply(profiles);
			if (path === "api/files/shared-settings.json")
				return reply({ defaultModel: "global" });
			if (path === "api/files/models.json") return reply({ providers: {} });
			if (path.endsWith("/settings"))
				return reply({ defaultTools: [], unknown: "keep" });
			if (path === "api/prompt")
				return reply({
					messages: [
						{ role: "assistant", content: [{ type: "text", text: "Hello" }] },
					],
				});
			return reply({ error: "missing" }, 404);
		}),
	);
});
afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

test("sends a one-shot prompt with the selected profile", async () => {
	render(() => <App />);
	await screen.findByRole("link", { name: "Settings" });
	const selector = (await screen.findByLabelText(
		"Profile",
	)) as HTMLSelectElement;
	await waitFor(() => expect(selector.options).toHaveLength(2));
	fireEvent.change(selector, { target: { value: "test" } });
	flush();
	fireEvent.input(screen.getByLabelText("Prompt"), { target: { value: "Hi" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Send" }));
	await screen.findByText("Hello");
	const call = calls.find((item) => item.path === "api/prompt");
	expect(JSON.parse(String(call?.init?.body))).toEqual({
		prompt: "Hi",
		profileId: "test",
	});
	expect(new Headers(call?.init?.headers).get("X-Home-Pi")).toBe("1");
});

test("opens settings directly from its hash route", async () => {
	window.location.hash = "#/settings";
	render(() => <App />);
	expect(await screen.findByLabelText("Name")).toHaveValue("Default");
	expect(window.location.hash).toBe("#/settings");
});

test("keeps the prompt draft and response across route changes", async () => {
	render(() => <App />);
	const prompt = await screen.findByLabelText("Prompt");
	fireEvent.input(prompt, { target: { value: "Draft" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Send" }));
	await screen.findByText("Hello");
	fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
	await screen.findByLabelText("Name");
	fireEvent.click(screen.getByRole("link", { name: "Conversation" }));
	expect(await screen.findByText("Hello")).toBeInTheDocument();
	expect((screen.getByLabelText("Prompt") as HTMLTextAreaElement).value).toBe(
		"Draft",
	);
});

test("retains unsaved profile edits when switching is cancelled", async () => {
	render(() => <App />);
	fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
	flush();
	const name = (await screen.findByLabelText("Name")) as HTMLInputElement;
	fireEvent.input(name, { target: { value: "Unsaved" } });
	flush();
	const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
	fireEvent.click(screen.getByRole("button", { name: "Test profile" }));
	flush();
	expect(confirm).toHaveBeenCalled();
	expect(name.value).toBe("Unsaved");
	expect(
		calls.filter((item) => item.path === "api/profiles/test/settings"),
	).toHaveLength(0);
});

test("route navigation guards unsaved settings", async () => {
	render(() => <App />);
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

test("saves the complete profile settings without dropping unknown fields", async () => {
	render(() => <App />);
	fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
	flush();
	const settings = await screen.findByLabelText("Pi settings.json");
	fireEvent.input(settings, {
		target: {
			value: '{"defaultTools":[],"unknown":"keep","retry":{"enabled":false}}',
		},
	});
	flush();
	const form = settings.closest("form");
	if (!form) throw new Error("Profile form missing");
	fireEvent.submit(form);
	await screen.findByText("Saved. Changes apply to new sessions.");
	const call = calls.find(
		(item) =>
			item.path === "api/profiles/default/settings" &&
			item.init?.method === "PUT",
	);
	expect(JSON.parse(String(call?.init?.body))).toEqual({
		defaultTools: [],
		unknown: "keep",
		retry: { enabled: false },
	});
});

test("shared settings load automatically and protect unsaved changes", async () => {
	render(() => <App />);
	fireEvent.click(await screen.findByRole("link", { name: "Settings" }));
	await screen.findByLabelText("Name");
	const summary = screen.getByText("Shared provider configuration");
	const details = summary.closest("details");
	if (!details) throw new Error("Shared settings missing");
	details.open = true;
	fireEvent(details, new Event("toggle"));
	await waitFor(() =>
		expect(
			(screen.getByLabelText("JSON") as HTMLTextAreaElement).value,
		).toContain('"global"'),
	);
	const selector = screen.getByLabelText(
		"Configuration file",
	) as HTMLSelectElement;
	fireEvent.change(selector, { target: { value: "models.json" } });
	await waitFor(() =>
		expect(
			(screen.getByLabelText("JSON") as HTMLTextAreaElement).value,
		).toContain('"providers"'),
	);
	fireEvent.input(screen.getByLabelText("JSON"), {
		target: { value: '{"unsaved":true}' },
	});
	flush();
	vi.spyOn(window, "confirm").mockReturnValue(false);
	fireEvent.change(selector, { target: { value: "auth.json" } });
	flush();
	expect(selector.value).toBe("models.json");
	expect(screen.getByLabelText("JSON")).toHaveValue('{"unsaved":true}');
	fireEvent.click(screen.getByRole("link", { name: "Conversation" }));
	flush();
	expect(window.location.hash).toBe("#/settings");
});

test("reports missing editor access and leaves prompts available", async () => {
	vi.stubGlobal(
		"fetch",
		vi.fn(async (path: string) =>
			path === "api/editor" ? reply({ error: "Forbidden" }, 403) : reply({}),
		),
	);
	render(() => <App />);
	await screen.findByText(/Configuration is unavailable: Forbidden/);
	expect(
		screen.queryByRole("link", { name: "Settings" }),
	).not.toBeInTheDocument();
	expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
});
