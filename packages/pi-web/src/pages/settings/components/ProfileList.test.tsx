import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@solidjs/testing-library";
import { afterEach, expect, test, vi } from "vitest";
import ProfileList from "./ProfileList";

afterEach(cleanup);

test("puts the New profile button before the profile entries", () => {
	const onCreate = vi.fn();
	const onSelect = vi.fn();
	render(() => (
		<ProfileList
			profiles={[{ id: "default", name: "Default" }]}
			selectedId="default"
			busy={false}
			onCreate={onCreate}
			onSelect={onSelect}
		/>
	));
	const sidebar = within(
		screen.getByRole("complementary", { name: "Profiles" }),
	);
	expect(sidebar.getByRole("heading", { name: "Profiles" })).toBeVisible();
	const create = sidebar.getByRole("button", { name: "New profile" });
	const profile = sidebar.getByRole("button", {
		name: "Default",
		current: true,
	});
	expect(sidebar.getAllByRole("button")).toEqual([create, profile]);
	expect(create).toHaveTextContent("+ New");
	fireEvent.click(create);
	fireEvent.click(profile);
	expect(onCreate).toHaveBeenCalledOnce();
	expect(onSelect).toHaveBeenCalledWith("default");
});
