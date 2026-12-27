import { expect, vi } from "vitest";
import {
	type AccessPolicy,
	CONNECTION_PATH,
	createPiServices,
	createServer,
	TOOL_BRIDGE_PATH,
} from "../src/index.js";
import { test } from "./fixtures.js";

test.for([false, true])(
	"checks the local token with an additional policy hook: %s",
	async (hasHook, { store }) => {
		const storedToken = `Bearer ${(await store.loadToolBridgeCredential()).token}`;
		const allowToolBridge: AccessPolicy["allowToolBridge"] = async (
			req,
			{ verifyToken },
		) => req.headers["x-denied"] !== "1" && verifyToken();

		await using app = await createServer({
			store,
			...createPiServices(store),
			access: {
				allowRequest: () => true,
				authorize: () => true,
				...(hasHook ? { allowToolBridge } : {}),
			},
		});

		const accepted = await app.inject({
			url: CONNECTION_PATH,
			headers: { authorization: storedToken },
		});
		expect(accepted.statusCode).toBe(204);
		expect(accepted.headers["x-home-pi-assist-bridge"]).toBe("verified");

		const policyDenied = await app.inject({
			url: CONNECTION_PATH,
			headers: { authorization: storedToken, "x-denied": "1" },
		});
		expect(policyDenied.statusCode).toBe(hasHook ? 403 : 204);

		const invalidToken = await app.inject({
			url: CONNECTION_PATH,
			headers: { authorization: "Bearer wrong-token" },
		});
		expect(invalidToken.statusCode).toBe(403);
		expect((await app.inject({ url: TOOL_BRIDGE_PATH })).statusCode).toBe(200);
	},
);

test("external bridge authentication does not use or expose the stored token", async ({
	store,
}) => {
	const storedToken = `Bearer ${(await store.loadToolBridgeCredential()).token}`;
	const load = vi.spyOn(store, "loadToolBridgeCredential");
	const allowToolBridge = vi.fn<NonNullable<AccessPolicy["allowToolBridge"]>>(
		async (req, { verifyToken }) => {
			expect(verifyToken()).toBe(false);
			return req.headers.authorization === "Bearer custom-token";
		},
	);
	await using app = await createServer({
		store,
		...createPiServices(store),
		toolBridge: "external",
		access: {
			allowRequest: (req) => req.headers["x-denied"] !== "1",
			authorize: () => true,
			allowToolBridge,
		},
	});

	const accepted = await app.inject({
		url: CONNECTION_PATH,
		headers: { authorization: "Bearer custom-token" },
	});
	expect(accepted.statusCode).toBe(204);
	expect(accepted.headers["x-home-pi-assist-bridge"]).toBe("verified");
	const rejectedToken = await app.inject({
		url: CONNECTION_PATH,
		headers: { authorization: storedToken },
	});
	expect(rejectedToken.statusCode).toBe(403);
	const rejectedRequest = await app.inject({
		url: CONNECTION_PATH,
		headers: { authorization: "Bearer custom-token", "x-denied": "1" },
	});
	expect(rejectedRequest.statusCode).toBe(403);
	expect(allowToolBridge).toHaveBeenCalledTimes(2);
	expect((await app.inject({ url: TOOL_BRIDGE_PATH })).statusCode).toBe(404);
	expect(load).not.toHaveBeenCalled();
});

test("disabling the bridge skips storage and the policy hook", async ({
	store,
}) => {
	const load = vi.spyOn(store, "loadToolBridgeCredential");
	const allowToolBridge = vi.fn(() => true);
	await using app = await createServer({
		store,
		...createPiServices(store),
		toolBridge: false,
		access: {
			allowRequest: () => true,
			authorize: () => true,
			allowToolBridge,
		},
	});
	expect((await app.inject({ url: TOOL_BRIDGE_PATH })).statusCode).toBe(404);
	const rejected = await app.inject({
		url: CONNECTION_PATH,
		headers: { authorization: "Bearer unused" },
	});
	expect(rejected.statusCode).toBe(403);
	expect(load).not.toHaveBeenCalled();
	expect(allowToolBridge).not.toHaveBeenCalled();
});
