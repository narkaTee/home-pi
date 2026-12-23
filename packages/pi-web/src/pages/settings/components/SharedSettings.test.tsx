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

test("shared settings load automatically and protect unsaved changes", async () => {
	mockAppApi({
		respond: (path) => {
			if (path === "api/files/shared-settings.json")
				return reply({ defaultModel: "global" });
			if (path === "api/files/models.json") return reply({ providers: {} });
		},
	});
	render(() => {
		const state = createSharedSettings();
		return <SharedSettings state={state} />;
	});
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
});
