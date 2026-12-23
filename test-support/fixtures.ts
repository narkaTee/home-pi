import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base } from "vitest";

// biome-ignore lint/correctness/noEmptyPattern: Vitest requires a destructured fixture context.
export const test = base.extend("tempDir", async ({}, { onCleanup }) => {
	const dir = await mkdtempDisposable(join(tmpdir(), "home-pi-test-"));
	onCleanup(() => dir.remove());
	return dir.path;
});
