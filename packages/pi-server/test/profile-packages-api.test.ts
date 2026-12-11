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
	assert.equal(
		(await app.inject("/api/profiles/missing/packages")).statusCode,
		404,
	);
});

test("manages native packages per profile and rejects stale settings writes", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "profile-package-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const store = new DirectoryConfigStore(join(dir, "data"));
	await store.init();
	await store.createProfile("Other profile", "other");
	await store.saveProfileSettings("default", {
		defaultTools: [],
		future: { keep: true },
	});
	const root = join(dir, "packages");
	const fixture = join(root, "fixture");
	await mkdir(fixture, { recursive: true });
	await writeFile(
		join(fixture, "package.json"),
		JSON.stringify({ type: "module", pi: { extensions: ["extension.js"] } }),
	);
	await writeFile(
		join(fixture, "extension.js"),
		`export default function(pi) {
		pi.registerTool({ name: 'fixture_tool', label: 'Fixture', description: 'Fixture', parameters: { type: 'object', properties: {} }, execute: async () => ({content: []}) });
	}`,
	);
	await symlink(dir, join(root, "outside"));
	const services = createPiServices(store, { localPackageRoot: root });
	const app = await createServer({
		store,
		...services,
		publicDir: resolve("packages/pi-web/dist/client"),
		access: {
			allowRequest: () => true,
			authorize: (req) => !req.headers["x-test-denied"],
		},
	});
	t.after(() => app.close());
	const settingsUrl = "/api/profiles/default/settings";
	const packageUrl = "/api/profiles/default/packages";
	const before = await app.inject({ url: settingsUrl });
	const etag = before.headers.etag;
	assert.ok(etag);
	const post = (
		action: string,
		source: string,
		revision: string | undefined,
		extra = {},
	) =>
		app.inject({
			method: "POST",
			url: `${packageUrl}/${action}`,
			payload: { source },
			headers: { "if-match": revision, ...extra },
		});
	assert.equal(
		(await post("install", fixture, etag, { "x-test-denied": "1" })).statusCode,
		403,
	);
	assert.equal(
		(await post("install", join(root, "outside"), etag)).statusCode,
		400,
	);
	assert.equal(
		(await post("install", join(root, "missing"), etag)).statusCode,
		400,
	);
	assert.deepEqual(
		(await app.inject({ url: settingsUrl })).json(),
		before.json(),
	);
	const installed = await post("install", fixture, etag);
	assert.equal(installed.statusCode, 200, installed.body);
	assert.notEqual(installed.headers.etag, etag);
	const { settings, packages } = installed.json();
	const [{ source }] = packages;
	assert.deepEqual(settings, { ...before.json(), packages: [source] });
	assert.deepEqual(packages, [
		{ source, scope: "profile", filtered: false, installed: true },
	]);
	assert.deepEqual(
		(await app.inject({ url: "/api/profiles/other/packages" })).json(),
		[],
	);
	for (const url of [settingsUrl, "/api/files/settings.json"]) {
		assert.equal(
			(
				await app.inject({
					method: "PUT",
					url,
					payload: before.json(),
					headers: { "if-match": etag },
				})
			).statusCode,
			412,
		);
	}
	await Promise.all(
		["default", "other"].map(async (id) => {
			const session = await createSession({
				profileDir: store.profileDir(id),
				cwd: store.workspaceDir(id),
				sharedDir: store.sharedDir,
			});
			try {
				assert.equal(
					session.getAllTools().some((tool) => tool.name === "fixture_tool"),
					id === "default",
				);
			} finally {
				session.dispose();
			}
		}),
	);
	const filtered = { ...settings, packages: [{ source, skills: [] }] };
	const saved = await app.inject({
		method: "PUT",
		url: settingsUrl,
		payload: filtered,
		headers: { "if-match": installed.headers.etag },
	});
	assert.equal(saved.statusCode, 200, saved.body);
	const updated = await post("update", source, saved.headers.etag);
	assert.equal(updated.statusCode, 200, updated.body);
	assert.deepEqual(updated.json().settings, filtered);
	assert.equal(updated.json().packages[0].filtered, true);
	const removed = await post("remove", source, updated.headers.etag);
	assert.equal(removed.statusCode, 200, removed.body);
	assert.deepEqual(removed.json().settings, { ...before.json(), packages: [] });
	assert.deepEqual((await app.inject({ url: packageUrl })).json(), []);

	const installedInWorkspace = await app.inject({
		method: "POST",
		url: `${packageUrl}/install`,
		headers: { "if-match": removed.headers.etag },
		payload: { source: fixture, scope: "workspace" },
	});
	assert.equal(installedInWorkspace.statusCode, 200, installedInWorkspace.body);
	assert.equal(installedInWorkspace.headers.etag, removed.headers.etag);
	assert.deepEqual(installedInWorkspace.json().settings.packages, []);
	const [projectPackage] = installedInWorkspace.json().packages;
	assert.equal(projectPackage.scope, "workspace");
	const projectConfig = join(store.workspaceDir("default"), ".pi");
	assert.deepEqual(
		JSON.parse(await readFile(join(projectConfig, "settings.json"), "utf8"))
			.packages,
		[projectPackage.source],
	);
	await mkdir(join(projectConfig, "extensions"));
	await writeFile(
		join(projectConfig, "extensions", "loose.js"),
		(await readFile(join(fixture, "extension.js"), "utf8")).replace(
			"fixture_tool",
			"workspace_tool",
		),
	);
	for (const id of ["default", "other"]) {
		const session = await createSession({
			profileDir: store.profileDir(id),
			cwd: store.workspaceDir(id),
			sharedDir: store.sharedDir,
		});
		try {
			const names = session.getAllTools().map((tool) => tool.name);
			assert.equal(names.includes("fixture_tool"), id === "default");
			assert.equal(names.includes("workspace_tool"), id === "default");
		} finally {
			session.dispose();
		}
	}
	assert.equal(
		(await post("update", projectPackage.source, removed.headers.etag))
			.statusCode,
		200,
	);
	assert.equal(
		(await post("remove", projectPackage.source, removed.headers.etag))
			.statusCode,
		400,
	);
	const workspaceRemoved = await app.inject({
		method: "POST",
		url: `${packageUrl}/remove`,
		headers: { "if-match": removed.headers.etag },
		payload: { source: projectPackage.source, scope: "workspace" },
	});
	assert.equal(workspaceRemoved.statusCode, 200, workspaceRemoved.body);
	assert.deepEqual(workspaceRemoved.json().packages, []);

	// Hold the settings lock so the package operation stays pending long
	// enough to check that session startup and deletion cannot race it.
	const other = await app.inject("/api/profiles/other/settings");
	const gate = Promise.withResolvers<void>();
	const held = store.withProfileSettings("other", () => gate.promise);
	const pending = services.packages.changePackage(
		"other",
		"install",
		fixture,
		other.headers.etag,
	);
	try {
		await assert.rejects(
			services.sessions.createSession("other"),
			/PROFILE_BUSY/,
		);
		await assert.rejects(
			services.profiles.deleteProfile("other"),
			/PROFILE_BUSY/,
		);
	} finally {
		gate.resolve();
		await Promise.all([held, pending]);
	}
});
