import assert from "node:assert/strict";
import { test } from "node:test";
import type { FastifyRequest } from "fastify";
import { createAccess } from "../src/access.js";

test("trusted Core socket clients cannot watch, delete, or change configuration", async () => {
	const access = createAccess(false, async () => false);
	const request = (url: string, origin?: string) =>
		({
			url,
			headers: { host: "local-home-pi:8099", origin },
			protocol: "http",
			raw: { socket: { remoteAddress: "172.30.32.1" } },
		}) as unknown as FastifyRequest;
	const socket = request("/api/sessions/ws");
	assert.equal(await access.authorizeWebSocket(socket), true);
	for (const operation of [
		"session:create",
		"session:observe",
		"session:control",
	] as const)
		assert.equal(await access.authorize(socket, operation), true);
	for (const operation of [
		"session:list",
		"session:delete",
		"configuration:read",
		"configuration:write",
	] as const)
		assert.equal(await access.authorize(socket, operation), false);
	assert.equal(
		await access.authorizeWebSocket(
			request("/api/sessions/ws", "http://local-home-pi:8099"),
		),
		false,
	);
	assert.equal(access.allowRequest(request("/api/profiles")), false);
});

test("HA socket upgrades require the Supervisor peer, an allowed origin and an administrator", async () => {
	const access = createAccess(false, async (id) => id === "admin", [
		"https://ha.example",
	]);
	const check = (origin?: string, user?: string, address = "172.30.32.2") =>
		access.authorizeWebSocket({
			url: "/api/sessions/ws",
			headers: { host: "ha.local:8123", origin, "x-remote-user-id": user },
			protocol: "http",
			raw: { socket: { remoteAddress: address } },
		} as unknown as FastifyRequest);
	assert.equal(await check("http://ha.local:8123", "admin"), true);
	assert.equal(await check("https://ha.example", "admin"), true);
	assert.equal(await check("https://elsewhere.example", "admin"), false);
	assert.equal(await check(undefined, "admin"), false);
	assert.equal(await check("https://ha.example", "non-admin"), false);
	assert.equal(await check("https://ha.example"), false);
	assert.equal(await check("https://ha.example", "admin", "127.0.0.1"), false);
});

test("lending Assist tools requires both the Core peer and the shared token", () => {
	const access = createAccess(false, async () => true, [], "bridge-token");
	const check = (
		authorization?: string,
		address = "172.30.32.1",
		origin?: string,
	) =>
		access.authorizeTurnTools({
			url: "/api/sessions/ws",
			headers: { authorization, origin },
			raw: { socket: { remoteAddress: address } },
		} as unknown as FastifyRequest);
	assert.equal(check("Bearer bridge-token"), true);
	assert.equal(check(), false);
	assert.equal(check("Bearer wrong-token!"), false);
	assert.equal(check("Bearer bridge-token", "172.30.32.2"), false);
	assert.equal(
		check("Bearer bridge-token", "172.30.32.1", "http://ha.local"),
		false,
	);
});
