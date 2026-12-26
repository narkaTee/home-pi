import {
	bool,
	lit,
	map,
	method,
	obj,
	Server,
	Session,
	SessionId,
	str,
	union,
	unknown,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ConversationAnswer } from "./contract.ts";
import { profilesPlugin } from "./plugin.ts";

const request = str({ min: 1, max: 64 });

/** Server-only call to the session worker created for this Assist turn. */
export const AssistSession = profilesPlugin.remote("assist-session", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		run: method(
			obj({
				request,
				model: ModelChoice,
				instructions: str({ max: 850_000 }),
				text: str({ min: 1, max: 400_000 }),
				hasTools: bool(),
			}),
			ConversationAnswer,
		),
	},
});

/** The worker's own principal determines which lease it can call. */
export const AssistDispatch = profilesPlugin.remote("assist-dispatch", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		call: method(
			obj({
				request,
				id: str({ min: 1, max: 256 }),
				name: str({ min: 1, max: 64 }),
				args: map(unknown()),
			}),
			union([
				obj({ kind: lit("unavailable") }),
				obj({
					kind: lit("result"),
					text: str({ max: 512_000 }),
					error: bool(),
				}),
			]),
		),
	},
});
