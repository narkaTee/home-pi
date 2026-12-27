import type { FastifyRequest } from "fastify";

export type Operation =
	| "session:list"
	| "session:observe"
	| "session:create"
	| "session:delete"
	| "session:control"
	| "configuration:read"
	| "configuration:write"
	| "tool-bridge:read"
	| "tool-bridge:write";

export interface AccessPolicy {
	allowRequest(req: FastifyRequest): boolean | Promise<boolean>;
	authorizeWebSocket?(req: FastifyRequest): boolean | Promise<boolean>;
	/** Overrides the bridge decision. Call verifyToken to apply the built-in token check. */
	allowToolBridge?(
		req: FastifyRequest,
		auth: { verifyToken: () => boolean },
	): boolean | Promise<boolean>;
	authorize(
		req: FastifyRequest,
		operation: Operation,
		target?: { profileId: string; sessionId?: string },
	): boolean | Promise<boolean>;
}

export type ResolvedAccessPolicy = Omit<AccessPolicy, "allowToolBridge"> & {
	allowToolBridge(req: FastifyRequest): Promise<boolean>;
};
