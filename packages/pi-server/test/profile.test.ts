import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProfile } from "../src/profile-validation.js";

test("profile validates required fields and rejects unsupported tools", () => {
	const profile = {
		version: 1,
		defaultProvider: "openai",
		defaultModel: "model",
		systemPrompt: "Be helpful",
		tools: [],
	};
	assert.equal(parseProfile(profile).version, 1);
	assert.throws(() => parseProfile({ ...profile, tools: ["bash"] }));
	assert.throws(() => parseProfile({ ...profile, version: 2 }));
	assert.throws(() => parseProfile({ ...profile, systemPrompt: "" }));
});
