import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { createServer, DirectoryConfigStore } from "../src/index.js";

test("profile API manages identities and native settings", async () => {
	const dir = await mkdtemp(join(tmpdir(), "profiles-api-"));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	const calls: Array<{ text: string; profileId?: string }> = [];
	const app = await createServer({
		store,
		profiles: store,
		runtime: {
			deleteProfile: async (id) => store.deleteProfile(id),
			prompt: async (text, profileId) => {
				calls.push({ text, profileId });
				return {};
			},
		},
		publicDir: resolve("packages/pi-web/dist/client"),
		access: { allowRequest: () => true, authorize: () => true },
	});
	try {
		const created = await app.inject({
			method: "POST",
			url: "/api/profiles",
			payload: { name: "Kitchen" },
		});
		assert.equal(created.statusCode, 201);
		const { id } = created.json();
		assert.equal(
			(
				await app.inject({
					method: "POST",
					url: "/api/prompt",
					payload: { prompt: "hello", profileId: id },
				})
			).statusCode,
			200,
		);
		assert.equal(
			(
				await app.inject({
					method: "POST",
					url: "/api/prompt",
					payload: { prompt: "hello" },
				})
			).statusCode,
			200,
		);
		assert.equal(
			(
				await app.inject({
					method: "POST",
					url: "/api/prompt",
					payload: { prompt: "hello", profileId: 123 },
				})
			).statusCode,
			400,
		);
		assert.deepEqual(calls, [
			{ text: "hello", profileId: id },
			{ text: "hello", profileId: undefined },
		]);
		assert.deepEqual(
			(await app.inject({ url: `/api/profiles/${id}/settings` })).json(),
			{ defaultTools: [] },
		);
		const settings = {
			defaultTools: [],
			retry: { enabled: false },
			futureOption: "preserved",
		};
		assert.equal(
			(
				await app.inject({
					method: "PUT",
					url: `/api/profiles/${id}/settings`,
					payload: settings,
				})
			).statusCode,
			200,
		);
		assert.deepEqual(
			JSON.parse(
				await readFile(join(store.profileDir(id), "settings.json"), "utf8"),
			),
			settings,
		);
		assert.equal(
			(
				await app.inject({
					method: "PUT",
					url: `/api/profiles/${id}`,
					payload: { name: "Renamed" },
				})
			).json().name,
			"Renamed",
		);
		assert.equal((await app.inject({ url: "/api/profiles" })).json().length, 2);
		assert.equal(
			(await app.inject({ method: "DELETE", url: "/api/profiles/default" }))
				.statusCode,
			400,
		);
		assert.equal(
			(await app.inject({ method: "DELETE", url: `/api/profiles/${id}` }))
				.statusCode,
			204,
		);
		assert.equal(
			(await app.inject({ url: `/api/profiles/${id}` })).statusCode,
			404,
		);
	} finally {
		await app.close();
		await rm(dir, { recursive: true, force: true });
	}
});
