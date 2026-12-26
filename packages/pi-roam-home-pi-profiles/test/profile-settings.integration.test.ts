import assert from "node:assert/strict";
import { test } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { conversationSettings, createProfile } from "./support/profiles.ts";
import { createRoamFixture } from "./support/roam-fixture.ts";

test("a draft accepts settings once per revision", async (t) => {
	const env = await createRoamFixture(t);
	const { edit } = await createProfile(env);
	const settings = await conversationSettings(env);
	assert.deepEqual(
		await until(edit.profile, () => true, within("draft profile", env.context)),
		{ revision: 0, settings: null },
	);

	await edit.save({ revision: 0, settings }, env.context);

	assert.deepEqual(
		await until(
			edit.profile,
			({ revision }) => revision === 1,
			within("saved profile", env.context),
		),
		{ revision: 1, settings },
	);
	await assert.rejects(edit.save({ revision: 0, settings }, env.context), {
		code: "invalid",
	});
});

test("a chat model cannot be saved as an image model", async (t) => {
	const env = await createRoamFixture(t);
	const { edit } = await createProfile(env);
	const {
		model: { provider, model },
	} = await conversationSettings(env);

	await assert.rejects(
		edit.save(
			{ revision: 0, settings: { kind: "image", model: { provider, model } } },
			env.context,
		),
		{ code: "invalid" },
	);
	assert.deepEqual(
		await until(
			edit.profile,
			() => true,
			within("unchanged draft", env.context),
		),
		{ revision: 0, settings: null },
	);
});
