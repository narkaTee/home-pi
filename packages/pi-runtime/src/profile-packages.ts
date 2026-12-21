import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, relative, resolve, sep } from "node:path";
import {
	DefaultPackageManager,
	SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type { Profile } from "./profile.js";

export type PackageAction = "install" | "update" | "remove";
export type PackageScope = "profile" | "workspace";

export class PackageRequestError extends Error {}

const isRemote = (source: string) =>
	/^(?:npm:|git:|https?:\/\/|ssh:\/\/)/.test(source);
const resolveLocal = (base: string, source: string) =>
	source === "~"
		? homedir()
		: source.startsWith("~/")
			? resolve(homedir(), source.slice(2))
			: resolve(base, source);

export function profilePackageManager(profile: Profile, localRoot?: string) {
	const { cwd, profileDir } = profile;
	const settingsManager = SettingsManager.create(cwd, profileDir, {
		projectTrusted: true,
	});
	if (settingsManager.drainErrors().length) {
		throw new PackageRequestError(
			"Fix the profile or workspace settings JSON before managing packages.",
		);
	}
	const manager = new DefaultPackageManager({
		cwd,
		agentDir: profileDir,
		settingsManager,
		commandOutput: "capture",
	});
	const configured = () => manager.listConfiguredPackages();
	const list = () =>
		configured().map(({ source, scope, filtered, installedPath }) => ({
			source,
			scope:
				scope === "project" ? ("workspace" as const) : ("profile" as const),
			filtered,
			installed: Boolean(installedPath),
		}));
	return {
		list,
		async change(action: PackageAction, source: string, scope: PackageScope) {
			const local = scope === "workspace";
			if (action === "install") {
				if (!isRemote(source)) {
					if (!localRoot)
						throw new PackageRequestError(
							"Local package paths are disabled on this server.",
						);
					try {
						const root = await realpath(localRoot);
						source = await realpath(resolveLocal(cwd, source));
						const path = relative(root, source);
						if (
							isAbsolute(path) ||
							path === ".." ||
							path.startsWith(`..${sep}`)
						)
							throw new Error();
					} catch {
						throw new PackageRequestError(
							"Use an existing path inside the configured server package directory.",
						);
					}
				}
				await manager.installAndPersist(source, { local });
			} else {
				const wanted = local ? "project" : "user";
				if (
					!configured().some(
						(entry) =>
							entry.source === source &&
							(action === "update" || entry.scope === wanted),
					)
				) {
					throw new PackageRequestError(
						"This package is not configured in the requested scope. Reload the package list.",
					);
				}
				if (action === "update") {
					// Native Pi update matches npm/Git package identities in both scopes.
					// Local paths are loaded in place and do not have an updater.
					if (isRemote(source)) await manager.update(source);
				} else {
					const input = isRemote(source)
						? source
						: resolveLocal(local ? resolve(cwd, ".pi") : profileDir, source);
					await manager.removeAndPersist(input, { local });
				}
			}
			await settingsManager.flush();
			if (settingsManager.drainErrors().length) {
				throw new PackageRequestError(
					"Pi could not write the package settings.",
				);
			}
		},
	};
}
