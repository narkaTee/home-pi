import { createSignal, For, Show } from "solid-js";
import type { createProfileEditor } from "../profile-editor-state";

export default function ProfilePackages(props: {
	state: ReturnType<typeof createProfileEditor>;
}) {
	const state = props.state;
	const [source, setSource] = createSignal("");
	const disabled = state.busy;
	return (
		<section class="profile-packages" aria-labelledby="profile-packages-title">
			<h3 id="profile-packages-title">Packages</h3>
			<p>
				Packages can run code with the server’s permissions.{" "}
				<b>Install sources you trust.</b> Changes load in fresh sessions.
			</p>
			<p>
				<a href="https://pi.dev/packages" target="_blank" rel="noreferrer">
					Browse the Pi package gallery
				</a>
			</p>
			<p>
				Install and remove packages in the workspace. Packages declared in the
				profile can be updated here, or added and removed in the profile JSON.
			</p>
			<form
				onSubmit={async (event) => {
					event.preventDefault();
					if (disabled() || !source().trim()) return;
					if (
						window.confirm(
							"Install this package and trust it to run on the server?",
						)
					) {
						if (await state.changePackage("install", source())) setSource("");
					}
				}}
			>
				<label for="package-source">Package source</label>
				<input
					id="package-source"
					type="text"
					placeholder="npm:@scope/package or git:github.com/owner/repo"
					disabled={disabled()}
					required
					maxlength={2048}
					value={source()}
					onInput={(event) => setSource(event.currentTarget.value)}
				/>
				<div class="actions">
					<button
						type="button"
						class="secondary"
						disabled={state.busy()}
						onClick={state.reloadPackages}
					>
						Reload packages
					</button>
					<button type="submit" disabled={disabled() || !source().trim()}>
						Install package
					</button>
				</div>
			</form>
			<For
				each={state.packages()}
				fallback={
					<Show when={!state.packageError()}>
						<p>No packages configured in the profile or its workspace.</p>
					</Show>
				}
			>
				{(pkg) => (
					<div class="profile-package">
						<div>
							<code>{pkg.source}</code>
							<p>
								{pkg.scope === "workspace" ? "Workspace" : "Profile"} ·{" "}
								{pkg.installed ? "Installed" : "Not installed"}
								{pkg.filtered ? " · Filtered resources" : ""}
							</p>
						</div>
						<div class="actions">
							<button
								type="button"
								class="secondary"
								disabled={disabled()}
								aria-label={`Update ${pkg.source} (${pkg.scope})`}
								title="Pi updates matching packages in both scopes"
								onClick={() => void state.changePackage("update", pkg.source)}
							>
								Update
							</button>
							<Show when={pkg.scope === "workspace"}>
								<button
									type="button"
									class="secondary"
									disabled={disabled()}
									aria-label={`Remove ${pkg.source} (${pkg.scope})`}
									onClick={() => {
										if (
											window.confirm(
												`Remove ${pkg.source} from the workspace settings?`,
											)
										)
											void state.changePackage("remove", pkg.source);
									}}
								>
									Remove
								</button>
							</Show>
						</div>
					</div>
				)}
			</For>
			<p
				class={["status", { error: state.packageError() }]}
				role="status"
				aria-live="polite"
			>
				{state.packageStatus()}
			</p>
		</section>
	);
}
