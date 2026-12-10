import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	DirectoryConfigStore,
	SettingsConflict,
	settingsRevision,
} from "../src/config-store.js";
import { PackageService } from "../src/package-service.js";
import { ProfileActivity, ProfileBusyError } from "../src/profile-activity.js";
import { createProfileResources } from "../src/profile-resources.js";

test("checks revisions before mutating packages and releases the activity guard on failure", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "package-service-"));
	t.after(() => rm(root, { force: true, recursive: true }));
	const fixture = join(root, "fixture");
	await mkdir(fixture);
	const store = new DirectoryConfigStore(join(root, "data"));
	await store.init();
	const activity = new ProfileActivity();
	const resources = createProfileResources(store);
	let resolves = 0;
	const packages = new PackageService(
		store,
		{
			resolve: (id) => {
				resolves++;
				return resources.resolve(id);
			},
		},
		activity,
		root,
	);
	const before = settingsRevision(await store.readProfileSettings("default"));
	const release = activity.beginSession("default");
	await assert.rejects(
		packages.changePackage("default", "install", fixture, before),
		ProfileBusyError,
	);
	release();
	await assert.rejects(
		packages.changePackage("default", "install", fixture, "stale"),
		SettingsConflict,
	);
	assert.equal(resolves, 0);
	const installed = await packages.changePackage(
		"default",
		"install",
		fixture,
		before,
	);
	const [entry] = installed.packages;
	assert.ok(entry.installed);
	assert.equal(entry.scope, "profile");
	assert.deepEqual(await packages.listPackages("default"), [entry]);
	const removed = await packages.changePackage(
		"default",
		"remove",
		entry.source,
		settingsRevision(installed.settings),
	);
	assert.deepEqual(removed.packages, []);
});
