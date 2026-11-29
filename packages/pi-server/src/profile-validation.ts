import type { Profile } from "@home-pi/pi-runtime";

export interface StoredProfile extends Profile {
	version: 1;
	systemPrompt: string;
}

/** The first profile format intentionally supports no enabled tools. */
export function parseProfile(value: unknown): StoredProfile {
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new Error("Profile must be an object");
	const data = value as Record<string, unknown>;
	if (data.version !== undefined && data.version !== 1)
		throw new Error("Unsupported profile version");
	for (const key of ["defaultProvider", "defaultModel", "systemPrompt"]) {
		if (typeof data[key] !== "string" || !(data[key] as string).trim())
			throw new Error(`Set ${key} in profile.json`);
	}
	if (
		data.tools !== undefined &&
		(!Array.isArray(data.tools) || data.tools.length !== 0)
	)
		throw new Error("Profile tools are not supported yet");
	return {
		version: 1,
		defaultProvider: data.defaultProvider as string,
		defaultModel: data.defaultModel as string,
		systemPrompt: data.systemPrompt as string,
		tools: [],
	};
}
