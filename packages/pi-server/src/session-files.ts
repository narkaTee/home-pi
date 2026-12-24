import { join } from "node:path";

export function sessionFilesDir(profileDir: string, sessionId: string) {
	if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(sessionId))
		throw new Error("INVALID_INPUT");
	return join(profileDir, "files", sessionId);
}
