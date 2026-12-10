import assert from "node:assert/strict";
import { test } from "node:test";
import { ProfileActivity, ProfileBusyError } from "../src/profile-activity.js";

test("deletion and package changes wait for all session activity in a profile", () => {
	const activity = new ProfileActivity();
	const first = activity.beginSession("a");
	const second = activity.beginSession("a");
	assert.throws(() => activity.beginDeletion("a"), ProfileBusyError);
	assert.throws(() => activity.beginPackageChange("a"), ProfileBusyError);
	activity.beginPackageChange("b")();
	first();
	first();
	assert.throws(() => activity.beginDeletion("a"), ProfileBusyError);
	second();
	const deleted = activity.beginDeletion("a");
	assert.equal(activity.isDeleting("a"), true);
	assert.throws(() => activity.beginSession("a"), ProfileBusyError);
	assert.throws(() => activity.beginPackageChange("a"), ProfileBusyError);
	assert.throws(() => activity.beginDeletion("a"), ProfileBusyError);
	deleted();
	assert.equal(activity.isDeleting("a"), false);
	activity.beginSession("a")();
});

test("package changes exclude session activity across profiles only for a shared workspace", () => {
	for (const shared of [false, true]) {
		const activity = new ProfileActivity(shared);
		const running = activity.beginSession("a");
		if (shared)
			assert.throws(() => activity.beginPackageChange("b"), ProfileBusyError);
		else activity.beginPackageChange("b")();
		running();
		const changing = activity.beginPackageChange("a");
		assert.throws(() => activity.beginSession("a"), ProfileBusyError);
		assert.throws(() => activity.beginDeletion("a"), ProfileBusyError);
		if (shared) {
			assert.throws(() => activity.beginSession("b"), ProfileBusyError);
			assert.throws(() => activity.beginPackageChange("b"), ProfileBusyError);
		} else {
			activity.beginSession("b")();
			activity.beginPackageChange("b")();
		}
		changing();
		activity.beginDeletion("a")();
	}
});
