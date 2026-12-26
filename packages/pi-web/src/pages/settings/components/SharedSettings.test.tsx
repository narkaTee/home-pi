import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import { mockAppApi, reply } from "../../../test-utils/app-api";
import SharedSettings, { createSharedSettings } from "./SharedSettings";

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderProviderViews() {
	render(() => {
		const state = createSharedSettings();
		return (
			<>
				<button type="button" onClick={state.ensureLoaded}>
					Open providers
				</button>
				<SharedSettings state={state} />
			</>
		);
	});
	fireEvent.click(screen.getByRole("button", { name: "Open providers" }));
}

test("provider views load the existing files and protect unsaved edits", async () => {
	mockAppApi({
		respond: (path) => {
			if (path === "api/files/shared-settings.json")
				return reply({ defaultModel: "global" });
			if (path === "api/files/models.json") return reply({ providers: {} });
			if (path === "api/files/auth.json")
				return reply({ example: { type: "api_key", key: "fake-key" } });
		},
	});
	renderProviderViews();
	expect(await screen.findByLabelText("Model", { exact: true })).toHaveValue(
		"global",
	);
	fireEvent.click(screen.getByRole("button", { name: "Model definitions" }));
	await waitFor(() =>
		expect(
			(screen.getByLabelText("JSON") as HTMLTextAreaElement).value,
		).toContain('"providers"'),
	);
	fireEvent.input(screen.getByLabelText("JSON"), {
		target: { value: '{"unsaved":true}' },
	});
	flush();
	const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
	const credentials = screen.getByRole("button", { name: "Credentials" });
	fireEvent.click(credentials);
	flush();
	expect(credentials).toHaveAttribute("aria-pressed", "false");
	expect(screen.getByLabelText("JSON")).toHaveValue('{"unsaved":true}');
	confirm.mockReturnValue(true);
	fireEvent.click(credentials);
	await screen.findByText("Loaded");
	expect(
		screen.queryByRole("textbox", { name: "JSON" }),
	).not.toBeInTheDocument();
	fireEvent.click(screen.getByRole("button", { name: "Show JSON editor" }));
	await waitFor(() =>
		expect(
			(screen.getByRole("textbox", { name: "JSON" }) as HTMLTextAreaElement)
				.value,
		).toContain('"fake-key"'),
	);
});

test("the default model form saves only the edited values without dropping other keys", async () => {
	const fetch = mockAppApi({
		respond: (path, init) => {
			if (path === "api/files/shared-settings.json")
				return init?.method === "PUT"
					? reply({ saved: true })
					: reply({
							defaultProvider: "provider",
							defaultModel: "old",
							extra: { keep: true },
						});
		},
	});
	renderProviderViews();
	const model = await screen.findByLabelText("Model", { exact: true });
	fireEvent.input(model, { target: { value: "new" } });
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Save" }));
	await screen.findByText("Saved");
	const save = fetch.mock.calls.find(([, init]) => init?.method === "PUT")?.[1];
	expect(JSON.parse(String(save?.body))).toEqual({
		defaultProvider: "provider",
		defaultModel: "new",
		extra: { keep: true },
	});
});
