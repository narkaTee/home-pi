import { timingSafeEqual } from "node:crypto";
import { CONNECTION_PATH, type Operation } from "@home-pi/pi-server";
import type { FastifyRequest } from "fastify";

export function createAccess(
	standalone: boolean,
	allowedOrigins: readonly string[] = [],
	bridgeToken?: string,
) {
	const isIngressAdmin = (req: FastifyRequest) => {
		const address = req.raw.socket.remoteAddress;
		if (address !== "172.30.32.2" && address !== "::ffff:172.30.32.2")
			return false;

		// Supervisor strips client-supplied identity headers before forwarding its own.
		const id = req.headers["x-remote-user-id"];
		const groups = req.headers["x-remote-user-groups"];
		return (
			typeof id === "string" &&
			id.trim() !== "" &&
			typeof groups === "string" &&
			groups.split(",").some((group) => group.trim() === "system-admin")
		);
	};

	// HA Core uses host networking and reaches the app through the hassio bridge gateway.
	const fromCore = (req: FastifyRequest) =>
		!standalone &&
		["172.30.32.1", "::ffff:172.30.32.1", "fd0c:ac1e:2100::1"].includes(
			req.raw.socket.remoteAddress ?? "",
		) &&
		req.headers.origin === undefined &&
		req.headers["x-remote-user-id"] === undefined &&
		req.headers["x-remote-user-groups"] === undefined;
	const internalSessionRequest = (req: FastifyRequest) =>
		req.url.split("?")[0] === "/api/sessions/ws" && fromCore(req);
	const internalConnectionRequest = (req: FastifyRequest) =>
		req.method === "GET" &&
		req.url.split("?")[0] === CONNECTION_PATH &&
		fromCore(req);
	const access = {
		allowRequest(req: FastifyRequest) {
			return (
				standalone ||
				internalSessionRequest(req) ||
				internalConnectionRequest(req) ||
				isIngressAdmin(req)
			);
		},
		authorize(req: FastifyRequest, operation: Operation) {
			if (standalone) {
				const host = req.headers.host;
				return (
					["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
						req.raw.socket.remoteAddress ?? "",
					) &&
					!!host &&
					/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) &&
					(!req.headers.origin || req.headers.origin === `http://${host}`)
				);
			}
			if (internalSessionRequest(req))
				return (
					operation === "session:create" ||
					operation === "session:observe" ||
					operation === "session:control"
				);
			return isIngressAdmin(req);
		},
	};
	return {
		...access,
		authorizeTurnTools(req: FastifyRequest) {
			const supplied = req.headers.authorization;
			if (
				(!internalSessionRequest(req) && !internalConnectionRequest(req)) ||
				!bridgeToken ||
				typeof supplied !== "string"
			)
				return false;
			const actual = Buffer.from(supplied);
			const expected = Buffer.from(`Bearer ${bridgeToken}`);
			return (
				actual.length === expected.length && timingSafeEqual(actual, expected)
			);
		},
		authorizeWebSocket(req: FastifyRequest) {
			if (internalSessionRequest(req)) return true;
			const { origin, host } = req.headers;
			if (!access.allowRequest(req) || !host || !origin || origin === "null")
				return false;
			if (
				origin !== `${req.protocol}://${host}` &&
				(standalone || !allowedOrigins.includes(origin))
			)
				return false;
			return access.authorize(req, "session:observe");
		},
	};
}
