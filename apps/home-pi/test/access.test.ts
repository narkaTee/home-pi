import assert from "node:assert/strict";
import type { FastifyRequest } from "fastify";
import { test } from "vitest";
import { createAccess } from "../src/access.js";

const coreAddress = "172.30.32.1";
const supervisorAddress = "172.30.32.2";

function coreRequest(url: string, origin?: string) {
	return {
		url,
		headers: { host: "local-home-pi:8099", origin },
		protocol: "http",
		raw: { socket: { remoteAddress: coreAddress } },
	} as unknown as FastifyRequest;
}

test("trusted Core clients can upgrade the session socket but cannot read profiles", async () => {
	const access = createAccess(false);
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
		const access = createAccess(false);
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
		scenario: "administrator on an allowed origin",
		origin: "https://ha.example",
		user: "admin",
		allowed: true,
	},
	{
		scenario: "unlisted origin",
		origin: "https://elsewhere.example",
		user: "admin",
		allowed: false,
	},
	{ scenario: "missing origin", user: "admin", allowed: false },
	{
		scenario: "non-administrator",
		origin: "https://ha.example",
		user: "non-admin",
		groups: "system-users",
		allowed: false,
	},
	{ scenario: "missing user ID", origin: "https://ha.example", allowed: false },
	{
		scenario: "non-Supervisor peer",
		origin: "https://ha.example",
		user: "admin",
		address: "127.0.0.1",
		allowed: false,
	},
])(
	"HA socket upgrade: $scenario allowed=$allowed",
	async ({
		origin,
		user,
		groups = "system-users,system-admin",
		address = supervisorAddress,
		allowed,
	}) => {
		const access = createAccess(false, ["https://ha.example"]);
		const request = {
			url: "/api/sessions/ws",
			headers: {
				host: "ha.local:8123",
				origin,
				"x-remote-user-id": user,
				"x-remote-user-groups": groups,
			},
			protocol: "http",
			raw: { socket: { remoteAddress: address } },
		} as unknown as FastifyRequest;
		assert.equal(await access.authorizeWebSocket(request), allowed);
	},
);

test.for([
	{
		scenario: "Core peer with the shared token",
		authorization: "Bearer bridge-token",
		allowed: true,
	},
	{ scenario: "missing token", allowed: false },
	{
		scenario: "wrong token",
		authorization: "Bearer wrong-token!",
		allowed: false,
	},
	{
		scenario: "non-Core peer",
		authorization: "Bearer bridge-token",
		address: supervisorAddress,
		allowed: false,
	},
	{
		scenario: "browser origin",
		authorization: "Bearer bridge-token",
		origin: "http://ha.local",
		allowed: false,
	},
])(
	"lending Assist tools: $scenario allowed=$allowed",
	({ authorization, address = coreAddress, origin, allowed }) => {
		const access = createAccess(false, [], "bridge-token");
		const request = {
			url: "/api/sessions/ws",
			headers: { authorization, origin },
			raw: { socket: { remoteAddress: address } },
		} as unknown as FastifyRequest;
		assert.equal(access.authorizeTurnTools(request), allowed);
	},
);
