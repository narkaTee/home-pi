import assert from "node:assert/strict";
import {
	mkdir,
	mkdtemp,
	readFile,
	rm,
	unlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createSession } from "@home-pi/pi-runtime";
import { DirectoryConfigStore } from "../src/config-store/directory.js";

test("shared model defaults fall back below profile and project settings", async () => {
	const root = await mkdtemp(join(tmpdir(), "pi-global-model-"));
	try {
		const store = new DirectoryConfigStore(join(root, "data"));
		await store.init();
		const cwd = join(root, "workspace");
		await mkdir(cwd);
		const profileDir = store.profileDir("default");
		const resources = { profileDir, sharedDir: store.sharedDir, cwd };
		await store.save("models.json", {
			providers: {
				localtest: {
					baseUrl: "http://localhost:12345/v1",
					api: "openai-completions",
					apiKey: "unused",
					models: [{ id: "global" }, { id: "profile" }, { id: "project" }],
				},
			},
		});
		const shared = {
			defaultProvider: "localtest",
			defaultModel: "global",
			defaultTools: ["bash"],
			futureSetting: true,
		};
		await store.save("shared-settings.json", shared);
		assert.deepEqual(
			JSON.parse(await store.read("shared-settings.json")),
			shared,
		);
		assert.deepEqual(
			JSON.parse(
				await readFile(join(store.sharedDir, "settings.json"), "utf8"),
			),
			shared,
		);
		async function checkModel(id: string) {
			const session = await createSession(resources);
			try {
				assert.equal(session.model?.id, id);
				assert.equal(session.model?.provider, "localtest");
				assert.deepEqual(session.getActiveToolNames(), []);
			} finally {
				session.dispose();
			}
		}
		await checkModel("global");
		await writeFile(
			join(profileDir, "settings.json"),
			JSON.stringify({ defaultModel: "profile", defaultTools: [] }),
		);
		await checkModel("profile");
		await mkdir(join(cwd, ".pi"));
		await writeFile(
			join(cwd, ".pi", "settings.json"),
			JSON.stringify({ defaultModel: "project" }),
		);
		await checkModel("project");
		await unlink(join(cwd, ".pi", "settings.json"));
		await checkModel("profile");
		await writeFile(join(store.sharedDir, "settings.json"), "{");
		await assert.rejects(createSession(resources), /Invalid JSON/);
		await writeFile(
			join(store.sharedDir, "settings.json"),
			JSON.stringify({ defaultModel: 42 }),
		);
		await assert.rejects(
			createSession(resources),
			/defaultModel.*non-empty string/,
		);
		await unlink(join(store.sharedDir, "settings.json"));
		// Pi's native selection applies when no shared defaults are configured.
		await writeFile(
			join(profileDir, "settings.json"),
			JSON.stringify({
				defaultProvider: "localtest",
				defaultModel: "profile",
				defaultTools: [],
			}),
		);
		await checkModel("profile");
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});
