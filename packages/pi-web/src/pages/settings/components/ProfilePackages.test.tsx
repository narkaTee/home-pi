import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, expect, test, vi } from "vitest";
import ProfilePackages from "./ProfilePackages";

afterEach(cleanup);

test("allows updating both package scopes but removing only workspace packages", () => {
	render(() => (
		<ProfilePackages
			busy={false}
			onChange={vi.fn()}
			onReload={vi.fn()}
			packages={[
				{
					source: "npm:profile-package",
					scope: "profile",
					installed: true,
					filtered: false,
				},
				{
					source: "npm:workspace-package",
					scope: "workspace",
					installed: true,
					filtered: false,
				},
			]}
			error={false}
			status=""
		/>
	));
	expect(screen.queryByLabelText("Install scope")).not.toBeInTheDocument();
	expect(
		screen.getByRole("button", {
			name: "Update npm:profile-package (profile)",
		}),
	).toBeEnabled();
	expect(
		screen.getByRole("button", {
			name: "Update npm:workspace-package (workspace)",
		}),
	).toBeEnabled();
	expect(
		screen.getByRole("button", {
			name: "Remove npm:workspace-package (workspace)",
		}),
	).toBeEnabled();
	expect(
		screen.queryByRole("button", {
			name: "Remove npm:profile-package (profile)",
		}),
	).not.toBeInTheDocument();
});
