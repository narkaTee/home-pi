import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const imageFormats = {
	jpg: "image/jpeg",
	png: "image/png",
	gif: "image/gif",
	webp: "image/webp",
} as const;
const imageIdPattern =
	/^\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const maxImageBytes = 10 * 1024 * 1024;

export async function saveSessionImage(
	dir: string,
	image: { mimeType: string; data: string },
) {
	const extension = Object.entries(imageFormats).find(
		([, mime]) => mime === image.mimeType,
	)?.[0];
	if (!extension) throw new Error("Unsupported generated image format.");
	if (Buffer.byteLength(image.data, "base64") > maxImageBytes)
		throw new Error("Generated image exceeds the size limit.");
	const bytes = Buffer.from(image.data, "base64");
	if (!bytes.length || bytes.toString("base64") !== image.data)
		throw new Error("The image provider returned invalid image data.");
	const id = `${String(Date.now()).padStart(13, "0")}-${randomUUID()}`;
	const path = join(dir, `${id}.${extension}`);
	await mkdir(dir, { recursive: true, mode: 0o700 });
	try {
		await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST")
			await rm(path, { force: true }).catch(() => {});
		throw error;
	}
	return id;
}

export async function readSessionImage(dir: string, reference: string) {
	if (reference !== "latest" && !imageIdPattern.test(reference)) return;
	try {
		const entries = await readdir(dir, { withFileTypes: true });
		const images = entries.flatMap((entry) => {
			if (!entry.isFile()) return [];
			const [id, extension, extra] = entry.name.split(".");
			if (
				!imageIdPattern.test(id) ||
				extra !== undefined ||
				!Object.hasOwn(imageFormats, extension)
			)
				return [];
			return [
				{
					id,
					file: entry.name,
					mimeType: imageFormats[extension as keyof typeof imageFormats],
				},
			];
		});
		const image =
			reference === "latest"
				? images.sort((a, b) => b.id.localeCompare(a.id))[0]
				: images.find(({ id }) => id === reference);
		if (!image) return;
		return {
			mimeType: image.mimeType,
			bytes: await readFile(join(dir, image.file)),
		};
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
}

export function sessionFilesDir(profileDir: string, sessionId: string) {
	if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(sessionId))
		throw new Error("INVALID_INPUT");
	return join(profileDir, "files", sessionId);
}
