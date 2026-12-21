import assert from "node:assert/strict";
import {
	mkdir,
	mkdtemp,
	readFile,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { createSession } from "@home-pi/pi-runtime";
import {
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "../src/index.js";

test("package routes return 503 when profiles exist but package management is unavailable", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "profile-package-unavailable-"));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	const app = await createServer({
		store,
		profiles: createPiServices(store).profiles,
		publicDir: resolve("packages/pi-web/dist/client"),
		access: { allowRequest: () => true, authorize: () => true },
	});
	t.after(async () => {
		await app.close();
		await rm(dir, { recursive: true, force: true });
	});
	const path = "/api/profiles/default/packages";
	assert.equal((await app.inject(path)).statusCode, 503);
	assert.equal(
		(
			await app.inject({
				method: "POST",
				url: `${path}/install`,
				payload: { source: "npm:example" },
			})
		).statusCode,
		503,
	);
});

test("package routes resolve profiles through the package service", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "profile-package-lookup-"));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	let lookups = 0;
	const getProfile = store.getProfile.bind(store);
	store.getProfile = (id) => {
		lookups++;
		return getProfile(id);
	};
	const resolveProfile = store.resolveProfile.bind(store);
	store.resolveProfile = async (id, options) => {
		if (id === "broken")
			throw Object.assign(new Error("Workspace unavailable"), {
				code: "ENOENT",
			});
		return resolveProfile(id, options);
	};
	const app = await createServer({
		store,
		packages: createPiServices(store).packages,
		publicDir: resolve("packages/pi-web/dist/client"),
		access: { allowRequest: () => true, authorize: () => true },
	});
	t.after(async () => {
		await app.close();
		await rm(dir, { recursive: true, force: true });
	});
	const list = (id: string) => app.inject(`/api/profiles/${id}/packages`);
	const install = (id: string) =>
		app.inject({
			method: "POST",
			url: `/api/profiles/${id}/packages/install`,
			payload: { source: "npm:example" },
		});
	assert.equal((await list("default")).statusCode, 200);
	assert.equal(lookups, 1);
	for (const response of [await list("missing"), await install("missing")]) {
		assert.equal(response.statusCode, 404);
		assert.deepEqual(response.json(), { error: "Profile not found" });
	}
	for (const response of [await list("bad.id"), await install("bad.id")]) {
		assert.equal(response.statusCode, 400);
		assert.deepEqual(response.json(), { error: "Invalid profile ID" });
	}
	assert.equal((await list("broken")).statusCode, 400);
	assert.equal((await install("broken")).statusCode, 502);
});

test("adds and removes workspace packages while still listing and updating both scopes", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "profile-package-"));
	const store = new DirectoryConfigStore(join(dir, "data"));
	await store.init();
	await store.createProfile("Other profile", "other");
	const root = join(dir, "packages");
	const workspaceFixture = join(root, "workspace-fixture");
	const profileFixture = join(root, "profile-fixture");
	for (const [fixture, name] of [
		[workspaceFixture, "workspace_tool"],
		[profileFixture, "profile_tool"],
	]) {
		await mkdir(fixture, { recursive: true });
		await writeFile(
			join(fixture, "package.json"),
			JSON.stringify({ type: "module", pi: { extensions: ["extension.js"] } }),
		);
		await writeFile(
			join(fixture, "extension.js"),
			`export default function(pi) {
				pi.registerTool({ name: '${name}', label: '${name}', description: 'Fixture', parameters: { type: 'object', properties: {} }, execute: async () => ({content: []}) });
			}`,
		);
	}
	await symlink(dir, join(root, "outside"));
	const settings = {
		defaultTools: [],
		future: { keep: true },
		packages: [{ source: profileFixture, skills: [] }],
	};
	const initial = await store.readProfileSettings("default");
	await store.saveProfileSettings("default", settings, initial.revision);
	const app = await createServer({
		store,
		...createPiServices(store, { localPackageRoot: root }),
		publicDir: resolve("packages/pi-web/dist/client"),
		access: {
			allowRequest: () => true,
			authorize: (req) => !req.headers["x-test-denied"],
		},
	});
	t.after(async () => {
		await app.close();
		await rm(dir, { recursive: true, force: true });
	});
	const settingsUrl = "/api/profiles/default/settings";
	const packageUrl = "/api/profiles/default/packages";
	const before = await app.inject(settingsUrl);
	const etag = before.headers.etag;
	assert.ok(etag);
	const post = (action: string, source: string, scope?: string, headers = {}) =>
		app.inject({
			method: "POST",
			url: `${packageUrl}/${action}`,
			payload: { source, scope },
			headers,
		});
	const [profilePackage] = (await app.inject(packageUrl)).json();
	assert.deepEqual(profilePackage, {
		source: profileFixture,
		scope: "profile",
		filtered: true,
		installed: true,
	});
	assert.equal(
		(
			await post("install", workspaceFixture, undefined, {
				"x-test-denied": "1",
			})
		).statusCode,
		403,
	);
	assert.equal(
		(await post("install", workspaceFixture, "profile")).statusCode,
		400,
	);
	assert.equal(
		(await post("remove", profilePackage.source, "profile")).statusCode,
		400,
	);
	assert.equal((await post("remove", profilePackage.source)).statusCode, 400);
	assert.equal((await post("install", join(root, "outside"))).statusCode, 400);
	assert.equal((await post("install", join(root, "missing"))).statusCode, 400);

	const installed = await post("install", workspaceFixture);
	assert.equal(installed.statusCode, 200, installed.body);
	assert.equal(installed.headers.etag, undefined);
	const [workspacePackage] = installed
		.json()
		.packages.filter((entry: { scope: string }) => entry.scope === "workspace");
	assert.ok(workspacePackage.installed);
	assert.equal(installed.json().packages.length, 2);
	const workspaceSettings = join(
		store.workspaceDir("default"),
		".pi",
		"settings.json",
	);
	assert.deepEqual(
		JSON.parse(await readFile(workspaceSettings, "utf8")).packages,
		[workspacePackage.source],
	);
	assert.deepEqual(
		(await app.inject("/api/profiles/other/packages")).json(),
		[],
	);
	for (const id of ["default", "other"]) {
		const session = await createSession({
			profileDir: store.profileDir(id),
			cwd: store.workspaceDir(id),
			sharedDir: store.sharedDir,
		});
		try {
			const names = session.getAllTools().map((tool) => tool.name);
			assert.equal(names.includes("profile_tool"), id === "default");
			assert.equal(names.includes("workspace_tool"), id === "default");
		} finally {
			session.dispose();
		}
	}
	for (const source of [profilePackage.source, workspacePackage.source]) {
		const updated = await post("update", source);
		assert.equal(updated.statusCode, 200, updated.body);
		assert.deepEqual(updated.json(), installed.json());
	}
	const removed = await post("remove", workspacePackage.source, "workspace");
	assert.equal(removed.statusCode, 200, removed.body);
	assert.deepEqual(removed.json(), { packages: [profilePackage] });
	assert.deepEqual(
		JSON.parse(await readFile(workspaceSettings, "utf8")).packages,
		[],
	);
	const after = await app.inject(settingsUrl);
	assert.deepEqual(after.json(), settings);
	assert.equal(after.headers.etag, etag);
});
