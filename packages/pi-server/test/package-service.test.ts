import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PackageRequestError } from "@home-pi/pi-runtime";
import { DirectoryConfigStore } from "../src/config-store/directory.js";
import { PackageService } from "../src/package-service.js";
import { ProfileActivity, ProfileBusyError } from "../src/profile-activity.js";
import { createProfileResources } from "../src/profile-resources.js";

test("package changes exclude session activity and release the guard on failure", async (t) => {
	const root = await mkdtemp(join(tmpdir(), "package-service-"));
	t.after(() => rm(root, { force: true, recursive: true }));
	const fixture = join(root, "fixture");
	await mkdir(fixture);
	const store = new DirectoryConfigStore(join(root, "data"));
	await store.init();
	const activity = new ProfileActivity();
	const resources = createProfileResources(store);
	const gate = Promise.withResolvers<void>();
	let resolves = 0;
	const packages = new PackageService(
		{
			resolve: async (id) => {
				resolves++;
				await gate.promise;
				return resources.resolve(id);
			},
		},
		activity,
		root,
	);
	const release = activity.beginSession("default");
	await assert.rejects(
		packages.changePackage("default", "install", fixture),
		ProfileBusyError,
	);
	release();
	assert.equal(resolves, 0);
	const pending = packages.changePackage(
		"default",
		"install",
		join(root, "missing"),
	);
	const failed = assert.rejects(pending, PackageRequestError);
	try {
		assert.throws(() => activity.beginSession("default"), ProfileBusyError);
		assert.throws(() => activity.beginDeletion("default"), ProfileBusyError);
	} finally {
		gate.resolve();
		await failed;
	}
	const installed = await packages.changePackage("default", "install", fixture);
	const [entry] = installed.packages;
	assert.ok(entry.installed);
	assert.equal(entry.scope, "workspace");
	assert.deepEqual(await packages.listPackages("default"), [entry]);
	const removed = await packages.changePackage(
		"default",
		"remove",
		entry.source,
	);
	assert.deepEqual(removed.packages, []);
});
