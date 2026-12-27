import { expect, test, vi } from "vitest";
import {
	type AccessPolicy,
	createServer,
	TOOL_BRIDGE_PATH,
} from "../src/index.js";

test.for([
	{ method: "GET", url: "/api/editor", permission: "configuration:read" },
	{
		method: "GET",
		url: "/api/files/auth.json",
		permission: "configuration:read",
	},
	{
		method: "PUT",
		url: "/api/files/auth.json",
		payload: {},
		permission: "configuration:write",
	},
	{ method: "GET", url: TOOL_BRIDGE_PATH, permission: "tool-bridge:read" },
	{ method: "POST", url: TOOL_BRIDGE_PATH, permission: "tool-bridge:read" },
	{ method: "PUT", url: TOOL_BRIDGE_PATH, permission: "tool-bridge:write" },
] as const)(
	"$method $url enforces $permission",
	async ({ permission, ...request }) => {
		const authorize = vi.fn<AccessPolicy["authorize"]>().mockReturnValue(false);
		await using app = await createServer({
			store: {
				read: async () => "{}",
				save: async () => {},
				loadToolBridgeCredential: async () => ({
					get token() {
						throw new Error("Unauthorized token read");
					},
					rotate: async () => {
						throw new Error("Unauthorized token rotation");
					},
				}),
			},
			access: { allowRequest: () => true, authorize },
		});

		expect((await app.inject(request)).statusCode).toBe(403);
		expect(authorize).toHaveBeenCalledExactlyOnceWith(
			expect.anything(),
			permission,
		);
	},
);

test("server routes preserve the caller's access policy receiver", async () => {
	class Policy implements AccessPolicy {
		#allowed = true;
		allowRequest() {
			return this.#allowed;
		}
		authorize() {
			return this.#allowed;
		}
	}
	await using app = await createServer({
		store: { read: async () => "{}", save: async () => {} },
		access: new Policy(),
	});
	expect((await app.inject("/api/editor")).statusCode).toBe(200);
});

test("Tool Bridge settings routes are disabled unless configured", async () => {
	await using app = await createServer({
		store: { read: async () => "{}", save: async () => {} },
		access: { allowRequest: () => true, authorize: () => true },
	});
	for (const method of ["GET", "POST", "PUT"] as const) {
		expect(
			(await app.inject({ method, url: TOOL_BRIDGE_PATH })).statusCode,
		).toBe(404);
	}
});
