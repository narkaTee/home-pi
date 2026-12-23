import { writeFile } from "node:fs/promises";

export function writeJson(path: string, value: unknown) {
	return writeFile(path, JSON.stringify(value));
}
