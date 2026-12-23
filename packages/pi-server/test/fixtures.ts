import { join } from "node:path";
import { test as base } from "../../../test-support/fixtures.js";
import { DirectoryConfigStore } from "../src/index.js";

export const test = base.extend("store", async ({ tempDir }) => {
	const store = new DirectoryConfigStore(join(tempDir, "data"));
	await store.init();
	return store;
});
