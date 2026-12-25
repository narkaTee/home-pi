import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@solidjs/testing-library";
import { createSignal, flush, Show } from "solid-js";
import { afterEach, expect, test, vi } from "vitest";
import {
	profiles as fixtureProfiles,
	mockAppApi,
	reply,
} from "../../../test-utils/app-api";
import { createProfileEditor } from "../profile-editor-state";
import ProfileEditor from "./ProfileEditor";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

function setup(options?: Parameters<typeof mockAppApi>[0]) {
	const fetch = mockAppApi(options);
	let state!: ReturnType<typeof createProfileEditor>;
	render(() => {
		const [profiles, setProfiles] = createSignal(
			options?.profiles ?? fixtureProfiles,
		);
		state = createProfileEditor({
			profiles,
			setProfiles,
			access: () => "allowed",
			refreshProfiles: async () => profiles(),
		});
		return (
			<Show when={state.id()} keyed>
				{(id) => <ProfileEditor id={id} state={state} />}
			</Show>
		);
	});
	return { fetch, state };
}

test("saves the complete profile settings without dropping unknown fields", async () => {
	const { fetch, state } = setup();
	fireEvent.click(await screen.findByRole("button", { name: "JSON" }));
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
	await waitFor(() =>
		expect(state.status()).toBe("Saved. Changes apply to new sessions."),
	);
	const call = fetch.mock.calls.find(
		([path, init]) =>
			path === "api/profiles/default/settings" && init?.method === "PUT",
	)?.[1];
	expect(JSON.parse(String(call?.body))).toEqual({
		defaultTools: [],
		unknown: "keep",
		retry: { enabled: false },
	});
});

test("sets and disables the image tool using profile metadata", async () => {
	const { fetch, state } = setup({
		profiles: [
			{ id: "default", name: "Default", imageGenerationProfileId: "deleted" },
			...fixtureProfiles.slice(1),
		],
		respond(path, init) {
			if (path !== "api/profiles/default" || init?.method !== "PUT") return;
			const { name, imageGenerationProfileId } = JSON.parse(String(init.body));
			return reply({
				id: "default",
				name,
				...(imageGenerationProfileId && { imageGenerationProfileId }),
			});
		},
	});
	const select = await screen.findByLabelText("Image generation profile");
	expect(select).toHaveValue("deleted");
	expect(
		within(select).getByRole("option", { name: "deleted (unavailable)" }),
	).toBeInTheDocument();
	for (const value of ["test", ""]) {
		fireEvent.change(select, { target: { value } });
		flush();
		await state.save();
		expect(select).toHaveValue(value);
	}
	const writes = fetch.mock.calls.filter(([, init]) => init?.method === "PUT");
	expect(
		writes.map(([path, init]) => [path, JSON.parse(String(init?.body))]),
	).toEqual([
		[
			"api/profiles/default",
			{ name: "Default", imageGenerationProfileId: "test" },
		],
		[
			"api/profiles/default",
			{ name: "Default", imageGenerationProfileId: null },
		],
	]);
});

test("form and JSON edit the same draft without dropping other settings", async () => {
	const { fetch, state } = setup();
	expect(await screen.findByLabelText("Default provider")).toHaveValue("");
	fireEvent.click(screen.getByRole("button", { name: "JSON" }));
	fireEvent.input(await screen.findByLabelText("Pi settings.json"), {
		target: {
			value:
				'{"defaultTools":[],"unknown":"keep","defaultThinkingLevel":"high","retry":{"enabled":true,"maxRetries":4,"futureOption":"keep"}}',
		},
	});
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Form" }));
	const thinking = await screen.findByLabelText("Default thinking level");
	const retry = screen.getByLabelText("Retry");
	expect(thinking).toHaveValue("high");
	expect(retry).toHaveValue("true");
	fireEvent.change(thinking, { target: { value: "low" } });
	flush();
	fireEvent.change(retry, { target: { value: "false" } });
	flush();
	fireEvent.input(screen.getByLabelText("Default provider"), {
		target: { value: "custom" },
	});
	flush();
	fireEvent.input(screen.getByLabelText("Default model"), {
		target: { value: "model-id" },
	});
	flush();
	fireEvent.click(screen.getByRole("button", { name: "JSON" }));
	const settings = (await screen.findByLabelText(
		"Pi settings.json",
	)) as HTMLTextAreaElement;
	const expected = {
		defaultTools: [],
		unknown: "keep",
		defaultProvider: "custom",
		defaultModel: "model-id",
		defaultThinkingLevel: "low",
		retry: { enabled: false, maxRetries: 4, futureOption: "keep" },
	};
	expect(JSON.parse(settings.value)).toEqual(expected);
	fireEvent.click(screen.getByRole("button", { name: "Form" }));
	const editor = within(screen.getByRole("form", { name: "Profile editor" }));
	fireEvent.click(editor.getByRole("button", { name: "Save" }));
	await waitFor(() =>
		expect(state.status()).toBe("Saved. Changes apply to new sessions."),
	);
	const writes = fetch.mock.calls.filter(([, init]) => init?.method === "PUT");
	expect(writes).toHaveLength(1);
	expect(writes[0][0]).toBe("api/profiles/default/settings");
	expect(JSON.parse(String(writes[0][1]?.body))).toEqual(expected);
});

test("keeps invalid JSON until it is fixed and can unset overrides without clearing siblings", async () => {
	setup();
	fireEvent.click(await screen.findByRole("button", { name: "JSON" }));
	const settings = await screen.findByLabelText("Pi settings.json");
	fireEvent.input(settings, { target: { value: '{"retry":' } });
	flush();
	expect(screen.getByRole("button", { name: "Form" })).toBeDisabled();
	const editor = within(screen.getByRole("form", { name: "Profile editor" }));
	expect(editor.getByRole("button", { name: "Save" })).toBeDisabled();
	expect(settings).toHaveValue('{"retry":');
	expect(settings).toHaveAccessibleDescription(/Fix the JSON/);
	fireEvent.input(settings, { target: { value: "[]" } });
	flush();
	expect(settings).toHaveAccessibleDescription(
		/Settings must be a JSON object/,
	);
	fireEvent.input(settings, {
		target: {
			value:
				'{"defaultModel":"local","retry":{"enabled":false,"maxRetries":2}}',
		},
	});
	flush();
	fireEvent.click(screen.getByRole("button", { name: "Form" }));
	const retry = await screen.findByLabelText("Retry");
	expect(retry).toHaveValue("false");
	fireEvent.change(retry, { target: { value: "" } });
	flush();
	fireEvent.input(screen.getByLabelText("Default model"), {
		target: { value: "" },
	});
	flush();
	fireEvent.click(screen.getByRole("button", { name: "JSON" }));
	const updated = (await screen.findByLabelText(
		"Pi settings.json",
	)) as HTMLTextAreaElement;
	expect(JSON.parse(updated.value)).toEqual({ retry: { maxRetries: 2 } });
});

test("switching editor modes does not change the draft", async () => {
	const { state } = setup();
	fireEvent.click(await screen.findByRole("button", { name: "JSON" }));
	await screen.findByLabelText("Pi settings.json");
	fireEvent.click(screen.getByRole("button", { name: "Form" }));
	await screen.findByLabelText("Retry");
	expect(state.dirty()).toBe(false);
});
