import assert from "node:assert/strict";
import { createServer, DirectoryConfigStore } from "@home-pi/pi-server";
import { test } from "../../../test-support/fixtures.js";
import { createAccess } from "../src/access.js";

test.for([
	{ scenario: "verified administrator", id: "admin", status: 200 },
	{ scenario: "non-administrator", id: "user", status: 403 },
	{ scenario: "verification failure", id: "error", status: 403 },
	{ scenario: "missing user ID", id: "", status: 403 },
])(
	"editor access for $scenario returns $status",
	async ({ id, status }, { tempDir }) => {
		const store = new DirectoryConfigStore(tempDir);
		await store.init();
		await using app = await createServer({
			store,
			access: createAccess(false, async (id) => {
				if (id === "error") throw Error("offline");
				return id === "admin";
			}),
		});
		const response = await app.inject({
			url: "/api/editor",
			remoteAddress: "172.30.32.2",
			headers: { "x-remote-user-id": id },
		});
		assert.equal(response.statusCode, status);
	},
);
