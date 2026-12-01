import { fileURLToPath } from "node:url";

export const publicDir = fileURLToPath(
	new URL("./dist/client/", import.meta.url),
);
