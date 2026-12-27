import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	createAssistantMessageEventStream,
	getSystemMessageText,
} from "@earendil-works/pi-ai";
import {
	createSession,
	installTurnOptions,
	type PiSession,
} from "@home-pi/pi-runtime";
import { createPiServices, createServer } from "../src/index.js";
import { test } from "./fixtures.js";

test("closing the server runs native Pi session shutdown hooks", async ({
	tempDir: dir,
	store,
}) => {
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

test("exact turn prompts reach every model call and record only changes", async ({
	store,
}) => {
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
	const profile = {
		profileDir: store.profileDir("default"),
		sharedDir: store.sharedDir,
		cwd: join(store.profileDir("default"), "workspace"),
	};
	await mkdir(profile.cwd, { recursive: true });
	await writeFile(
		join(profile.profileDir, "settings.json"),
		JSON.stringify({
			defaultProvider: "localtest",
			defaultModel: "test-model",
			defaultTools: [],
		}),
	);
	await writeFile(join(profile.profileDir, "SYSTEM.md"), "Profile default");

	const requests: string[][] = [];
	const name = "remote_example";
	let toolCalls = 0;
	const tools = {
		prompt: "Legacy instructions",
		tools: [{ name, description: "Test tool", parameters: { type: "object" } }],
		async call() {
			toolCalls++;
			return { data: { ok: true }, error: false };
		},
		close() {},
	};
	function stubModel(session: PiSession) {
		session.agent.streamFunction = (model, context) => {
			const first = requests.length === 0;
			requests.push(
				context.messages.flatMap((message) =>
					message.role === "system" ? [getSystemMessageText(message)] : [],
				),
			);
			const stream = createAssistantMessageEventStream();
			stream.push({
				type: "done",
				reason: first ? "toolUse" : "stop",
				message: {
					role: "assistant",
					content: first
						? [{ type: "toolCall", id: "call_1", name, arguments: {} }]
						: [{ type: "text", text: "OK" }],
					api: model.api,
					provider: model.provider,
					model: model.id,
					timestamp: Date.now(),
					stopReason: first ? "toolUse" : "stop",
					usage: {
						input: 0,
						output: 0,
						cacheRead: 0,
						cacheWrite: 0,
						totalTokens: 0,
						cost: {
							input: 0,
							output: 0,
							cacheRead: 0,
							cacheWrite: 0,
							total: 0,
						},
					},
				},
			});
			return stream;
		};
	}
	async function prompt(session: PiSession, systemPrompt: string) {
		const clear = installTurnOptions(session, { systemPrompt, tools });
		try {
			await session.prompt("Hi");
		} finally {
			clear();
		}
	}

	const session = await createSession(profile);
	try {
		stubModel(session);
		await prompt(session, " Exact prompt A \n");
	} finally {
		session.dispose();
	}
	const resumed = await createSession(profile, {
		sessionId: session.sessionId,
	});
	try {
		stubModel(resumed);
		await prompt(resumed, " Exact prompt A \n");
		await prompt(resumed, "Exact prompt B");
		await resumed.prompt("No override");
		assert.equal(toolCalls, 1);
		assert.deepEqual(requests.slice(0, 4), [
			[" Exact prompt A \n"],
			[" Exact prompt A \n"],
			[" Exact prompt A \n"],
			["Exact prompt B"],
		]);
		assert.match(requests[4].join("\n"), /Profile default/);
		assert.doesNotMatch(
			requests[4].join("\n"),
			/Exact prompt|Legacy instructions/,
		);
		assert.deepEqual(
			resumed.sessionManager
				.getBranch()
				.flatMap((entry) =>
					entry.type === "custom" &&
					entry.customType === "home-pi:system-prompt-override"
						? [entry.data]
						: [],
				),
			[" Exact prompt A \n", "Exact prompt B", null],
		);
	} finally {
		resumed.dispose();
	}
});

test("runtime reads profile Pi files, shared models and workspace context", async ({
	tempDir: dir,
	store,
}) => {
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
		await writeFile(join(resources.profileDir, "SYSTEM.md"), "Updated prompt");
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
});
