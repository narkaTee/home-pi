import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { createSession } from "@home-pi/pi-runtime";
import { DirectoryConfigStore } from "../src/config-store/directory.js";
import { createPiServices, createServer } from "../src/index.js";

test("closing the server runs native Pi session shutdown hooks", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "pi-runtime-shutdown-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const store = new DirectoryConfigStore(join(dir, "data"));
	await store.init();
	const marker = join(dir, "shutdown");
	const extensions = join(store.profileDir("default"), "extensions");
	await mkdir(extensions);
	await writeFile(
		join(extensions, "shutdown.js"),
		`
		import { writeFile } from 'node:fs/promises';
		export default function(pi) {
			pi.on('session_shutdown', async ({ reason }) => {
				await writeFile(${JSON.stringify(marker)}, reason);
			});
		}
	`,
	);
	const services = createPiServices(store);
	const app = await createServer({
		store,
		...services,
		publicDir: resolve("packages/pi-web/dist/client"),
		access: { allowRequest: () => true, authorize: () => true },
	});
	try {
		await app.ready();
		await services.sessions.createSession("default");
	} finally {
		await app.close();
	}
	assert.equal(await readFile(marker, "utf8"), "quit");
});

test("runtime reads profile Pi files, shared models and workspace context", async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-runtime-"));
	try {
		const store = new DirectoryConfigStore(join(dir, "data"));
		await store.init();
		const other = await store.createProfile("Other");
		const cwd = join(dir, "workspace");
		await mkdir(cwd);
		await writeFile(join(cwd, "AGENTS.md"), "Workspace instructions");
		await store.save("models.json", {
			providers: {
				localtest: {
					baseUrl: "http://localhost:12345/v1",
					api: "openai-completions",
					apiKey: "unused",
					models: [{ id: "test-model" }],
				},
			},
		});
		for (const id of ["default", other.id]) {
			await writeFile(
				join(store.profileDir(id), "settings.json"),
				JSON.stringify({
					defaultProvider: "localtest",
					defaultModel: "test-model",
					defaultTools: [],
				}),
			);
			await writeFile(
				join(store.profileDir(id), "SYSTEM.md"),
				`Prompt for ${id}`,
			);
		}
		const marker = join(dir, "extension-started");
		await mkdir(join(store.profileDir(other.id), "extensions"));
		await writeFile(
			join(store.profileDir(other.id), "extensions", "example.js"),
			`import { writeFile } from 'node:fs/promises'; export default function(pi) { pi.on('session_start', async () => { await writeFile(${JSON.stringify(marker)}, 'started'); }); }`,
		);
		const resources = {
			profileDir: store.profileDir("default"),
			sharedDir: store.sharedDir,
			cwd,
		};
		const first = await createSession(resources);
		const second = await createSession({
			...resources,
			profileDir: store.profileDir(other.id),
		});
		try {
			assert.equal(first.model?.id, "test-model");
			assert.equal(second.model?.provider, "localtest");
			assert.equal(await readFile(marker, "utf8"), "started");
			assert.match(first.systemPrompt, /Prompt for default/);
			assert.match(second.systemPrompt, new RegExp(`Prompt for ${other.id}`));
			assert.match(first.systemPrompt, /Workspace instructions/);
			assert.deepEqual(first.getActiveToolNames(), []);
			await writeFile(
				join(resources.profileDir, "SYSTEM.md"),
				"Updated prompt",
			);
			await mkdir(join(cwd, ".pi"));
			await writeFile(
				join(cwd, ".pi", "settings.json"),
				JSON.stringify({ defaultTools: ["read"] }),
			);
			const updated = await createSession(resources);
			try {
				assert.match(updated.systemPrompt, /Updated prompt/);
				assert.deepEqual(updated.getActiveToolNames(), ["read"]);
				assert.match(first.systemPrompt, /Prompt for default/);
			} finally {
				updated.dispose();
			}
		} finally {
			first.dispose();
			second.dispose();
		}
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
