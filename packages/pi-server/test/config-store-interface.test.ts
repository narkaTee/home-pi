import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import {
	type ConfigStore,
	createPiServices,
	createServer,
	type ProfileMetadata,
	ProfileNotFound,
	type ProfileSettings,
	SettingsConflict,
} from "../src/index.js";

function memoryStore(): ConfigStore {
	const files = new Map<string, string>();
	const profiles = new Map<string, ProfileMetadata>([
		["default", { id: "default", name: "Default" }],
	]);
	const settings = new Map<string, ProfileSettings>([
		["default", { settings: {}, revision: '"memory-0"' }],
	]);
	let nextId = 0;
	let version = 0;
	return {
		async read(name) {
			return files.get(name) ?? "{}";
		},
		async save(name, value) {
			files.set(name, JSON.stringify(value));
		},
		async listProfiles() {
			return [...profiles.values()];
		},
		async getProfile(id) {
			const profile = profiles.get(id);
			if (!profile) throw new ProfileNotFound();
			return profile;
		},
		async createProfile(name) {
			const profile = { id: `profile-${++nextId}`, name };
			profiles.set(profile.id, profile);
			settings.set(profile.id, { settings: {}, revision: '"memory-0"' });
			return profile;
		},
		async updateProfile(id, name) {
			const profile = { ...(await this.getProfile(id)), name };
			profiles.set(id, profile);
			return profile;
		},
		async deleteProfile(id) {
			profiles.delete(id);
			settings.delete(id);
		},
		async resolveProfile() {
			throw new Error("No runtime directories in this test store");
		},
		async readProfileSettings(id) {
			const snapshot = settings.get(id);
			if (!snapshot) throw new Error("Profile settings not found");
			return snapshot;
		},
		async saveProfileSettings(id, value, revision) {
			const snapshot = settings.get(id);
			if (!snapshot || revision !== snapshot.revision)
				throw new SettingsConflict("Profile settings changed");
			const next = `"memory-${++version}"`;
			settings.set(id, { settings: value, revision: next });
			return next;
		},
	};
}

test("server and profile services use the supplied store and its revision tokens", async (t) => {
	const store = memoryStore();
	const app = await createServer({
		store,
		...createPiServices(store),
		publicDir: resolve("packages/pi-web/dist/client"),
		access: { allowRequest: () => true, authorize: () => true },
	});
	t.after(() => app.close());
	const saved = await app.inject({
		method: "PUT",
		url: "/api/files/models.json",
		payload: { providers: {} },
	});
	assert.equal(saved.statusCode, 200);
	assert.deepEqual((await app.inject("/api/files/models.json")).json(), {
		providers: {},
	});
	const created = await app.inject({
		method: "POST",
		url: "/api/profiles",
		payload: { name: "Kitchen" },
	});
	assert.equal(created.statusCode, 201);
	assert.deepEqual((await app.inject("/api/profiles")).json(), [
		{ id: "default", name: "Default" },
		{ id: "profile-1", name: "Kitchen" },
	]);
	const profileUrl = "/api/profiles/default/settings";
	const aliasUrl = "/api/files/settings.json";
	const snapshot = await app.inject(profileUrl);
	assert.equal(snapshot.headers.etag, '"memory-0"');
	const changed = await app.inject({
		method: "PUT",
		url: aliasUrl,
		headers: { "if-match": snapshot.headers.etag },
		payload: { defaultModel: "model" },
	});
	assert.equal(changed.statusCode, 200);
	assert.equal(changed.headers.etag, '"memory-1"');
	assert.equal((await app.inject(aliasUrl)).headers.etag, changed.headers.etag);
	assert.deepEqual((await app.inject(profileUrl)).json(), {
		defaultModel: "model",
	});
	const stale = await app.inject({
		method: "PUT",
		url: profileUrl,
		headers: { "if-match": snapshot.headers.etag },
		payload: {},
	});
	assert.equal(stale.statusCode, 412);
});
