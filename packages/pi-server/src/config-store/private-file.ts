import { randomUUID } from "node:crypto";
import { open, rename, unlink } from "node:fs/promises";

/** Stage an owner-only file next to its target before publishing it. */
export async function withPrivateStagedFile<T>(
	path: string,
	contents: string,
	publish: (temp: string) => Promise<T>,
	{ consumesStage = false } = {},
): Promise<T> {
	const temp = `${path}.${randomUUID()}.tmp`;
	const file = await open(temp, "wx", 0o600);
	let consumed = false;
	try {
		try {
			await file.writeFile(contents, "utf8");
		} finally {
			await file.close();
		}
		const result = await publish(temp);
		consumed = consumesStage;
		return result;
	} finally {
		// A successful rename already removed the staging path. Any other cleanup
		// failure must surface so a staged credential is not left behind unnoticed.
		if (!consumed) await unlink(temp);
	}
}

export function replacePrivateFile(path: string, contents: string) {
	return withPrivateStagedFile(path, contents, (temp) => rename(temp, path), {
		consumesStage: true,
	});
}
