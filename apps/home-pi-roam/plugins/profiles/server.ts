import {
	checkValue,
	defineFacet,
	invalid,
	isChordError,
	ThingId,
	until,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	Http,
	ServerRuntime,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { Profile, ProfileValue } from "./contract.ts";
import { messages } from "./messages.ts";
import { profilesPlugin } from "./plugin.ts";

const Settings = profilesPlugin.thingValue(Profile, "settings", {
	version: 1,
	schema: ProfileValue,
	empty: { revision: 0, settings: null },
});

export default defineFacet((host, self) => {
	self.contribute(Http, {
		routes: {
			"GET /x/home-pi/profiles/:workspace/:thing": {
				handler: async ({ params }, ctx) => {
					const { workspace, thing } = params;
					const hidden = { kind: "error", status: 404 } as const;
					if (
						!workspace ||
						!thing ||
						checkValue(WorkspaceId, workspace) ||
						checkValue(ThingId, thing)
					)
						return hidden;
					try {
						const ref = await ctx.get(Profile.contract, {
							workspace: workspace as WorkspaceId,
							thing: thing as ThingId,
						});
						const connect = withTicks(ref, "connect");
						if (!connect) return hidden;
						const { kind } = await connect.describe({}, ctx);
						const name = await until(ref.name, () => true, ctx);
						return { kind: "json", value: { name, kind } };
					} catch (error) {
						if (
							isChordError(error) &&
							(error.code === "forbidden" || error.code === "invalid")
						)
							return hidden;
						throw error;
					}
				},
			},
		},
	});
	thingServer(host, Profile, {
		values: [Settings],
		implement: ({ thing, workspace, self }) => {
			const profile = Settings.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			return {
				profile: () => profile.value,
				describe: async (_args, ctx) => ({
					kind:
						(await until(profile.value, () => true, ctx)).settings?.kind ??
						null,
				}),
				imageModels: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const offered = await root.get(SessionModels, {
							workspace,
							agents: "new",
						});
						await until(offered.complete, Boolean, root);
						const catalog = withTicks(offered, "worker");
						if (!catalog)
							throw invalid("args", "The model catalog is not available.");
						return catalog.typed({ type: "image" }, root);
					}, ctx),
				save: async ({ revision, settings }, ctx) => {
					await runtime.value.host.root(async (root) => {
						const offered = await root.get(SessionModels, {
							workspace,
							agents: "new",
						});
						await until(offered.complete, Boolean, root);
						const catalog = withTicks(offered, "worker");
						if (!catalog)
							throw invalid("args", "The model catalog is not available.");
						const rows =
							settings.kind === "image"
								? await catalog.typed({ type: "image" }, root)
								: await catalog.list({}, root);
						if (
							!rows.some(
								(row) =>
									row.provider === settings.model.provider &&
									row.models.some(
										(model) => model.model === settings.model.model,
									),
							)
						) {
							throw invalid(
								"args",
								"That model is not offered in this workspace.",
								{
									message: messages.message("modelUnavailable"),
								},
							);
						}
					}, ctx);
					return profile.update((current) => {
						if (current.revision !== revision) {
							throw invalid(
								"args",
								"The profile changed since the edit began.",
								{
									message: messages.message("profileChanged"),
								},
							);
						}
						if (current.settings && current.settings.kind !== settings.kind) {
							throw invalid(
								"args",
								"The type of a saved profile cannot change.",
							);
						}
						return { revision: revision + 1, settings };
					}, ctx);
				},
			};
		},
	});
});
