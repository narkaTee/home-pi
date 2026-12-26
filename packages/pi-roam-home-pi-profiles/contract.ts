import {
	admin,
	arr,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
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

export const AssistWorkspace = profilesPlugin.workspace("assist-workspace", {
	leaf: false,
	input: obj({}),
});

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

export const ConversationInput = obj({
	conversationId: opt(str({ min: 1, max: 256 })),
	messages: arr(
		obj({
			role: oneOf("user", "assistant"),
			text: str({ min: 1, max: 8_000 }),
		}),
		{ min: 1, max: 25 },
	),
});

export const ConversationAnswer = union([
	obj({ kind: lit("reply"), text: str() }),
	obj({
		kind: oneOf("not_configured", "model_unavailable", "provider_failed"),
	}),
]);
export type ConversationAnswer = Static<typeof ConversationAnswer>;

export const Profile = profilesPlugin.thing("profile", {
	version: 4,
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
