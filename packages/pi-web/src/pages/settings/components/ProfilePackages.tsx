import { createSignal, For, Show } from "solid-js";
import type { PackageAction, ProfilePackage } from "../profile-editor-state";
import styles from "./ProfilePackages.module.css";

export default function ProfilePackages(props: {
	busy: boolean;
	packages: ProfilePackage[];
	error: boolean;
	status: string;
	onChange: (action: PackageAction, source: string) => Promise<boolean>;
	onReload: () => void;
}) {
	const [source, setSource] = createSignal("");
	return (
		<section
			class={[styles.profilePackages, "panel-body"]}
			aria-labelledby="profile-packages-title"
		>
			<h3 id="profile-packages-title">Packages</h3>
			<p class={styles.trustNotice}>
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
					if (props.busy || !source().trim()) return;
					if (
						window.confirm(
							"Install this package and trust it to run on the server?",
						)
					) {
						if (await props.onChange("install", source())) setSource("");
					}
				}}
			>
				<label for="package-source">Package source</label>
				<input
					id="package-source"
					type="text"
					placeholder="npm:@scope/package or git:github.com/owner/repo"
					disabled={props.busy}
					required
					maxlength={2048}
					value={source()}
					onInput={(event) => setSource(event.currentTarget.value)}
				/>
				<div class="actions">
					<button
						type="button"
						class="secondary"
						disabled={props.busy}
						onClick={props.onReload}
					>
						Reload packages
					</button>
					<button type="submit" disabled={props.busy || !source().trim()}>
						Install package
					</button>
				</div>
			</form>
			<For
				each={props.packages}
				fallback={
					<Show when={!props.error}>
						<p>No packages configured in the profile or its workspace.</p>
					</Show>
				}
			>
				{(pkg) => (
					<div class={styles.profilePackage}>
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
								disabled={props.busy}
								aria-label={`Update ${pkg.source} (${pkg.scope})`}
								title="Pi updates matching packages in both scopes"
								onClick={() => void props.onChange("update", pkg.source)}
							>
								Update
							</button>
							<Show when={pkg.scope === "workspace"}>
								<button
									type="button"
									class="secondary"
									disabled={props.busy}
									aria-label={`Remove ${pkg.source} (${pkg.scope})`}
									onClick={() => {
										if (
											window.confirm(
												`Remove ${pkg.source} from the workspace settings?`,
											)
										)
											void props.onChange("remove", pkg.source);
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
				class={["status", { error: props.error }]}
				role="status"
				aria-live="polite"
			>
				{props.status}
			</p>
		</section>
	);
}
