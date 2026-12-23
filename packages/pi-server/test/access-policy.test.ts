import { expect, test, vi } from "vitest";
import { type AccessPolicy, createServer } from "../src/index.js";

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
] as const)(
	"$method $url enforces $permission",
	async ({ permission, ...request }) => {
		const authorize = vi.fn<AccessPolicy["authorize"]>().mockReturnValue(false);
		await using app = await createServer({
			store: { read: async () => "{}", save: async () => {} },
			access: { allowRequest: () => true, authorize },
		});

		expect((await app.inject(request)).statusCode).toBe(403);
		expect(authorize).toHaveBeenCalledExactlyOnceWith(
			expect.anything(),
			permission,
		);
	},
);
