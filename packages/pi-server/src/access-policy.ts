import type { FastifyRequest } from "fastify";

export type Operation =
	| "session:list"
	| "session:observe"
	| "session:create"
	| "session:delete"
	| "session:control"
	| "configuration:read"
	| "configuration:write";

export interface AccessPolicy {
	allowRequest(req: FastifyRequest): boolean | Promise<boolean>;
	authorizeWebSocket?(req: FastifyRequest): boolean | Promise<boolean>;
	authorizeTurnTools?(req: FastifyRequest): boolean;
	authorize(
		req: FastifyRequest,
		operation: Operation,
		target?: { profileId: string; sessionId?: string },
	): boolean | Promise<boolean>;
}
