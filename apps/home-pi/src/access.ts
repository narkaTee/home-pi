import type { FastifyRequest } from "fastify";

export type AdminVerifier = (id: string) => Promise<boolean>;

export function createAccess(standalone: boolean, isAdmin: AdminVerifier) {
	return {
		allowRequest(req: FastifyRequest) {
			const address = req.raw.socket.remoteAddress;
			return (
				req.url.split("?")[0] === "/rpc/conversation" ||
				standalone ||
				// only allow requests from the Homeassistant supervisor
				address === "172.30.32.2" ||
				address === "::ffff:172.30.32.2"
			);
		},
		async authorize(
			req: FastifyRequest,
			operation: import("@home-pi/pi-server").Operation,
		) {
			if (
				operation === "conversation" &&
				req.url.split("?")[0] === "/rpc/conversation"
			)
				return true;
			if (standalone) {
				const host = req.headers.host;
				return (
					["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
						req.raw.socket.remoteAddress ?? "",
					) &&
					!!host &&
					/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) &&
					req.headers["x-home-pi"] === "1" &&
					(!req.headers.origin || req.headers.origin === `http://${host}`)
				);
			}
			const id = req.headers["x-remote-user-id"];
			if (req.headers["x-home-pi"] !== "1" || typeof id !== "string" || !id)
				return false;
			try {
				return await isAdmin(id);
			} catch {
				return false;
			}
		},
	};
}
