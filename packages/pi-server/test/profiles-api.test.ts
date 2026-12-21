import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import type { PiSession } from "@home-pi/pi-runtime";
import {
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "../src/index.js";

test("profile API manages identities and native settings", async () => {
	const dir = await mkdtemp(join(tmpdir(), "profiles-api-"));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	const app = await createServer({
		store,
		profiles: createPiServices(store).profiles,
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
		const snapshot = await app.inject({ url: `/api/profiles/${id}/settings` });
		assert.deepEqual(snapshot.json(), { defaultTools: [] });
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
					headers: { "if-match": snapshot.headers.etag },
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
		const invalidProfile = "/api/profiles/bad.id";
		for (const response of [
			await app.inject(invalidProfile),
			await app.inject(`${invalidProfile}/settings`),
			await app.inject({
				method: "PUT",
				url: invalidProfile,
				payload: { name: "Kitchen" },
			}),
			await app.inject({
				method: "PUT",
				url: `${invalidProfile}/settings`,
				payload: {},
			}),
			await app.inject({ method: "DELETE", url: invalidProfile }),
		]) {
			assert.equal(response.statusCode, 400);
			assert.deepEqual(response.json(), { error: "Invalid profile ID" });
		}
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

test("profile deletion rejects active turns and notifies session observers", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "profiles-delete-api-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const store = new DirectoryConfigStore(dir);
	await store.init();
	const { id } = await store.createProfile("Kitchen");
	const turn = Promise.withResolvers<void>();
	const settled = Promise.withResolvers<void>();
	let disposals = 0;
	const services = createPiServices(store, {
		sessionFactory: async () =>
			({
				sessionId: "pi-id",
				messages: [],
				subscribe: () => () => {},
				prompt: () => turn.promise,
				dispose: () => {
					disposals++;
				},
			}) as unknown as PiSession,
	});
	const unsubscribe = services.sessions.subscribe((event) => {
		if (event.type === "turn_finished") settled.resolve();
	});
	const app = await createServer({
		store,
		...services,
		publicDir: resolve("packages/pi-web/dist/client"),
		access: { allowRequest: () => true, authorize: () => true },
	});
	const events: string[] = [];
	const stopObserving = services.sessions.subscribe((event) =>
		events.push(event.type),
	);
	try {
		const { sessionId } = await services.sessions.createSession(id);
		await services.sessions.startTurn(id, sessionId, "hello");
		const remove = () =>
			app.inject({ method: "DELETE", url: `/api/profiles/${id}` });
		assert.equal((await remove()).statusCode, 409);
		assert.equal(disposals, 0);
		turn.resolve();
		await settled.promise;
		assert.equal((await remove()).statusCode, 204);
		assert.equal(disposals, 1);
		assert.equal(events.at(-1), "profile_deleted");
	} finally {
		turn.resolve();
		stopObserving();
		unsubscribe();
		await app.close();
	}
});
