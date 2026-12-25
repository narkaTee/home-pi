export interface Profile {
	id: string;
	name: string;
	imageGenerationProfileId?: string;
}
export type ProfileCapabilities =
	| {
			status: "ready";
			model?: { provider: string; id: string };
			capabilities: {
				chat: boolean;
				generateImage: boolean;
				imageInput: boolean;
			};
	  }
	| { status: "unavailable" | "ambiguous" };

export async function api<T = unknown>(
	path: string,
	options: RequestInit = {},
): Promise<T> {
	return (await apiResult<T>(path, options)).value;
}
export async function apiResult<T>(path: string, options: RequestInit = {}) {
	const response = await fetch(path, options);
	const text = await response.text();
	if (!response.ok) {
		let message = text;
		try {
			message = JSON.parse(text).error || text;
		} catch {
			/* Non-JSON response. */
		}
		throw new Error(message || `Request failed (${response.status})`);
	}
	return {
		value: (text ? JSON.parse(text) : undefined) as T,
		revision: response.headers.get("ETag"),
	};
}
export function jsonOptions(method: string, value: unknown): RequestInit {
	return {
		method,
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(value),
	};
}
export function message(error: unknown) {
	return error instanceof Error ? error.message : String(error);
}
export function jsonObject(text: string): Record<string, unknown> {
	const parsed: unknown = JSON.parse(text);
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
		throw new Error("Settings must be a JSON object.");
	return parsed as Record<string, unknown>;
}
