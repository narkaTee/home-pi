import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { DirectoryConfigStore } from "../src/config-store/directory.js";
import {
	ProfileNotFound,
	SettingsConflict,
} from "../src/config-store/index.js";
import { ProfileActivity, ProfileBusyError } from "../src/profile-activity.js";
import { ProfileService } from "../src/profile-service.js";

test("deletion blocks while a profile is active and closes sessions before removing its data", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "profile-service-"));
	t.onTestFinished(() => rm(root, { force: true, recursive: true }));
	const store = new DirectoryConfigStore(root);
	await store.init();
	await store.createProfile("Kitchen", "kitchen");
	const activity = new ProfileActivity();
	const closing = Promise.withResolvers<void>();
	const finishing = Promise.withResolvers<void>();
	const events: string[] = [];
	const profiles = new ProfileService(store, activity, {
		async closeProfileSessions(id) {
			assert.equal(id, "kitchen");
			events.push("closing");
			closing.resolve();
			await finishing.promise;
		},
		publishProfileDeleted(id) {
			events.push(`deleted:${id}`);
		},
	});
	await assert.rejects(
		profiles.deleteProfile("default"),
		/Cannot delete default profile/,
	);
	const release = activity.beginSession("kitchen");
	await assert.rejects(profiles.deleteProfile("kitchen"), ProfileBusyError);
	assert.deepEqual(events, []);
	release();
	const deletion = profiles.deleteProfile("kitchen");
	try {
		await closing.promise;
		assert.ok((await stat(store.profileDir("kitchen"))).isDirectory());
		assert.throws(() => activity.beginSession("kitchen"), ProfileBusyError);
	} finally {
		finishing.resolve();
		await deletion;
	}
	assert.deepEqual(events, ["closing", "deleted:kitchen"]);
	await assert.rejects(store.getProfile("kitchen"), ProfileNotFound);
	assert.equal(activity.isDeleting("kitchen"), false);
});

test("settings writes return the new revision and reject stale edits", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "profile-settings-"));
	t.onTestFinished(() => rm(root, { force: true, recursive: true }));
	const store = new DirectoryConfigStore(root);
	await store.init();
	const profiles = new ProfileService(store, new ProfileActivity(), {
		closeProfileSessions() {},
		publishProfileDeleted() {},
	});
	const { revision } = await profiles.readProfileSettings("default");
	const value = { defaultTools: [], future: { preserve: true } };
	const saved = profiles.saveProfileSettings("default", value, revision);
	const stale = profiles.saveProfileSettings("default", {}, revision);
	const [after] = await Promise.all([
		saved,
		assert.rejects(stale, SettingsConflict),
	]);
	assert.notEqual(after, revision);
	assert.deepEqual(await profiles.readProfileSettings("default"), {
		settings: value,
		revision: after,
	});
});
