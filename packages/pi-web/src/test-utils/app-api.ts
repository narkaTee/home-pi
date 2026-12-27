import { vi } from "vitest";
import type { Profile, ProfileCapabilities } from "../api";

export const profiles: Profile[] = [
	{ id: "default", name: "Default" },
	{ id: "test", name: "Test profile" },
];
export const chatCapabilities = {
	status: "ready",
	capabilities: { chat: true, imageInput: true, generateImage: false },
} as const;

export function reply(
	value: unknown,
	status = 200,
	headers?: Record<string, string>,
) {
	return new Response(JSON.stringify(value), {
		status,
		headers: { "Content-Type": "application/json", ...headers },
	});
}

export function mockAppApi(
	options: {
		profiles?: Profile[];
		capabilities?: Record<string, ProfileCapabilities>;
		editorAllowed?: boolean;
		respond?: (
			path: string,
			init?: RequestInit,
		) => Response | Promise<Response> | undefined;
	} = {},
) {
	const fetch = vi.fn(async (path: string, init?: RequestInit) => {
		const override = options.respond?.(path, init);
		if (override) return override;
		if (path === "api/editor")
			return options.editorAllowed === false
				? reply({ error: "Forbidden" }, 403)
				: reply({ enabled: true });
		if (path === "api/profiles") return reply(options.profiles ?? profiles);
		const capability = /^api\/profiles\/([^/]+)\/capabilities$/.exec(path);
		if (capability)
			return reply(options.capabilities?.[capability[1]] ?? chatCapabilities);
		if (path.endsWith("/packages")) return reply([]);
		if (path.endsWith("/settings"))
			return reply({ defaultTools: [], unknown: "keep" }, 200, {
				ETag: '"initial"',
			});
		return reply({ error: "missing" }, 404);
	});
	vi.stubGlobal("fetch", fetch);
	return fetch;
}
