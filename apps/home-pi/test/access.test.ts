import assert from "node:assert/strict";
import type { FastifyRequest } from "fastify";
import { test } from "vitest";
import { createAccess } from "../src/access.js";

const coreAddress = "172.30.32.1";
const supervisorAddress = "172.30.32.2";

function coreRequest(url: string, origin?: string) {
	return {
		url,
		method: "GET",
		headers: { host: "local-home-pi:8099", origin },
		protocol: "http",
		raw: { socket: { remoteAddress: coreAddress } },
	} as unknown as FastifyRequest;
}

test("trusted Core clients can upgrade the session socket but cannot read profiles", async () => {
	const access = createAccess();
	assert.equal(
		await access.authorizeWebSocket(coreRequest("/api/sessions/ws")),
		true,
	);
	assert.equal(
		await access.authorizeWebSocket(
			coreRequest("/api/sessions/ws", "http://local-home-pi:8099"),
		),
		false,
	);
	assert.equal(access.allowRequest(coreRequest("/api/profiles")), false);
});

test.for([
	{ operation: "session:create", allowed: true },
	{ operation: "session:observe", allowed: true },
	{ operation: "session:control", allowed: true },
	{ operation: "session:list", allowed: false },
	{ operation: "session:delete", allowed: false },
	{ operation: "configuration:read", allowed: false },
	{ operation: "configuration:write", allowed: false },
] as const)(
	"trusted Core socket: $operation allowed=$allowed",
	async ({ operation, allowed }) => {
		const access = createAccess();
		assert.equal(
			await access.authorize(coreRequest("/api/sessions/ws"), operation),
			allowed,
		);
	},
);

test.for([
	{
		scenario: "administrator on the same origin",
		origin: "http://ha.local:8123",
		user: "admin",
		allowed: true,
	},
	{
		scenario: "administrator on the same HTTPS origin",
		origin: "https://ha.local:8123",
		forwardedProto: "https",
		user: "admin",
		allowed: true,
	},
	{
		scenario: "different origin",
		origin: "https://elsewhere.example",
		forwardedProto: "https",
		user: "admin",
		allowed: false,
	},
	{
		scenario: "different scheme",
		origin: "http://ha.local:8123",
		forwardedProto: "https",
		user: "admin",
		allowed: false,
	},
	{ scenario: "missing origin", user: "admin", allowed: false },
	{
		scenario: "non-administrator",
		origin: "http://ha.local:8123",
		user: "non-admin",
		groups: "system-users",
		allowed: false,
	},
	{
		scenario: "missing user ID",
		origin: "http://ha.local:8123",
		allowed: false,
	},
	{
		scenario: "non-Supervisor peer",
		origin: "https://ha.local:8123",
		forwardedProto: "https",
		user: "admin",
		address: "127.0.0.1",
		allowed: false,
	},
])(
	"HA socket upgrade: $scenario allowed=$allowed",
	async ({
		origin,
		forwardedProto,
		user,
		groups = "system-users,system-admin",
		address = supervisorAddress,
		allowed,
	}) => {
		const access = createAccess();
		const request = {
			url: "/api/sessions/ws",
			headers: {
				host: "ha.local:8123",
				origin,
				"x-forwarded-proto": forwardedProto,
				"x-remote-user-id": user,
				"x-remote-user-groups": groups,
			},
			protocol: "http",
			raw: { socket: { remoteAddress: address } },
		} as unknown as FastifyRequest;
		assert.equal(await access.authorizeWebSocket(request), allowed);
	},
);

test("the bridge requires both a direct Core connection and a valid token", () => {
	const access = createAccess();
	const valid = { verifyToken: () => true };
	const invalid = { verifyToken: () => false };
	for (const url of ["/api/sessions/ws", "/api/connection"]) {
		assert.equal(access.allowToolBridge(coreRequest(url), valid), true);
		assert.equal(access.allowToolBridge(coreRequest(url), invalid), false);
		assert.equal(
			access.allowToolBridge(coreRequest(url, "http://ha.local"), valid),
			false,
		);
	}
	assert.equal(
		access.allowToolBridge(coreRequest("/api/profiles"), valid),
		false,
	);
	const admin = {
		url: "/api/sessions/ws",
		headers: {
			"x-remote-user-id": "admin",
			"x-remote-user-groups": "system-admin",
		},
		raw: { socket: { remoteAddress: supervisorAddress } },
	} as unknown as FastifyRequest;
	assert.equal(access.allowToolBridge(admin, valid), false);
	assert.equal(access.authorize(admin, "tool-bridge:read"), true);
	assert.equal(access.authorize(admin, "tool-bridge:write"), true);
});
