import {
	admin,
	arr,
	int,
	lit,
	method,
	nul,
	obj,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	ModelId,
	ProviderId,
	TypedProviderRows,
} from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { profilesPlugin } from "./plugin.ts";

const ImageModel = obj({ provider: ProviderId, model: ModelId });
const ChatFields = { model: ModelChoice, instructions: str({ max: 8_000 }) };

export const ProfileKind = union([
	lit("conversation"),
	lit("data"),
	lit("image"),
]);

export const ProfileSettings = union([
	obj({ kind: lit("conversation"), ...ChatFields }),
	obj({ kind: lit("data"), ...ChatFields }),
	obj({ kind: lit("image"), model: ImageModel }),
]);
export type ProfileSettings = Static<typeof ProfileSettings>;

export const ProfileValue = obj({
	revision: int({ min: 0 }),
	settings: union([ProfileSettings, nul()]),
});

export const Profile = profilesPlugin.thing("profile", {
	version: 2,
	make: { atLeast: admin, for: "people" },
	placeAtLeast: admin,
	input: obj({}),
	state: { profile: ProfileValue },
	methods: {
		save: method(obj({ revision: int({ min: 0 }), settings: ProfileSettings })),
		imageModels: method(obj({}), arr(TypedProviderRows)),
		describe: method(obj({}), obj({ kind: union([ProfileKind, nul()]) })),
	},
	ticks: {
		connect: {
			atLeast: viewer,
			for: "people",
			label: messages.message("connect"),
			gives: ["describe"],
		},
		read: {
			atLeast: admin,
			for: "people",
			label: messages.message("read"),
			gives: ["profile", "imageModels"],
		},
		edit: {
			atLeast: admin,
			for: "people",
			label: messages.message("edit"),
			gives: ["read", "save"],
		},
	},
});
