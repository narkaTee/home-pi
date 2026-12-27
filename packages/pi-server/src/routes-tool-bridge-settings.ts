import type { FastifyInstance } from "fastify";
import type { AccessPolicy } from "./access-policy.js";
import type { ToolBridgeSettings } from "./config-store/index.js";

export const TOOL_BRIDGE_PATH = "/api/setting/bridge-token";

export function registerToolBridgeSettingsRoutes(
	app: FastifyInstance,
	bridge: ToolBridgeSettings,
	access: AccessPolicy,
) {
	app.get(TOOL_BRIDGE_PATH, async (req, reply) => {
		if (!(await access.authorize(req, "tool-bridge:read")))
			return reply.code(403).send({ error: "Forbidden" });
		return { available: true };
	});
	app.post(TOOL_BRIDGE_PATH, async (req, reply) => {
		if (!(await access.authorize(req, "tool-bridge:read")))
			return reply.code(403).send({ error: "Forbidden" });
		return { token: bridge.token };
	});
	app.put(TOOL_BRIDGE_PATH, async (req, reply) => {
		if (!(await access.authorize(req, "tool-bridge:write")))
			return reply.code(403).send({ error: "Forbidden" });
		await bridge.rotate();
		return { rotated: true };
	});
}
