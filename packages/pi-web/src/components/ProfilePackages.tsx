import { createSignal, For, Show } from "solid-js";
import type {
	createProfileEditor,
	PackageScope,
} from "../profile-editor-state";

export default function ProfilePackages(props: {
	state: ReturnType<typeof createProfileEditor>;
}) {
	const state = props.state;
	const [source, setSource] = createSignal("");
	const [scope, setScope] = createSignal<PackageScope>("profile");
	const disabled = () => state.busy() || state.dirty();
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
			<Show when={state.dirty()}>
				<p>Save or discard profile edits before managing packages.</p>
			</Show>
			<form
				onSubmit={async (event) => {
					event.preventDefault();
					if (disabled() || !source().trim()) return;
					if (
						window.confirm(
							"Install this package and trust it to run on the server?",
						)
					) {
						if (await state.changePackage("install", source(), scope()))
							setSource("");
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
				<label for="package-scope">Install scope</label>
				<select
					id="package-scope"
					value={scope()}
					disabled={disabled()}
					onChange={(event) =>
						setScope(
							event.currentTarget.value === "workspace"
								? "workspace"
								: "profile",
						)
					}
				>
					<option value="profile">Profile</option>
					<option value="workspace">Workspace (.pi)</option>
				</select>
				<div class="actions">
					<button
						type="button"
						class="secondary"
						disabled={state.busy()}
						onClick={state.reload}
					>
						Reload profile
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
							<button
								type="button"
								class="secondary"
								disabled={disabled()}
								aria-label={`Remove ${pkg.source} (${pkg.scope})`}
								onClick={() => {
									if (
										window.confirm(
											`Remove ${pkg.source} from the ${pkg.scope} settings?`,
										)
									)
										void state.changePackage("remove", pkg.source, pkg.scope);
								}}
							>
								Remove
							</button>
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
