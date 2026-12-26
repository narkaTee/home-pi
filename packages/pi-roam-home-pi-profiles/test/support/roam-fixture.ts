import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT,
	Workspace,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";

async function stagePlugin() {
	const source = new URL("../../", import.meta.url);
	const plugin = await mkdtemp(join(tmpdir(), "home-pi-profiles-"));
	try {
		await cp(fileURLToPath(source), plugin, {
			recursive: true,
			filter: (path) => !["node_modules", "test"].includes(basename(path)),
		});
		// Roam needs an installed dependency rather than a workspace symlink.
		const installed = join(plugin, "node_modules", "@home-pi", "protocol");
		await mkdir(installed, { recursive: true });
		for (const name of ["package.json", "generated"]) {
			await cp(new URL(`../protocol/${name}`, source), join(installed, name), {
				recursive: true,
			});
		}
		return plugin;
	} catch (error) {
		await rm(plugin, { recursive: true, force: true });
		throw error;
	}
}

export async function createRoamFixture(t: TestContext) {
	const context = withAbortSignal(t.signal, BACKGROUND_CONTEXT);
	const plugin = await stagePlugin();
	let server: Awaited<ReturnType<typeof testServer>> | undefined;
	t.after(async () => {
		try {
			await server?.close(BACKGROUND_CONTEXT);
		} finally {
			await rm(plugin, { recursive: true, force: true });
		}
	});

	const running = await testServer(
		{ plugins: [plugin, TEST_MODEL_PROVIDER] },
		context,
	);
	server = running;
	const person = await owner(running, context);
	const workspace = await running.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return things.pi({}, ctx);
	}, context);
	const client = await running.client(person, context);
	const place = await client.get(Workspace, { workspace }, context);
	return {
		server: running,
		context,
		person,
		client,
		workspace,
		place,
		origin: `http://127.0.0.1:${running.port}`,
	};
}

export type RoamFixture = Awaited<ReturnType<typeof createRoamFixture>>;

export function workspaceShare(env: RoamFixture) {
	const share = withTicks(env.place, "share");
	assert.ok(share, "fixture owner can share workspace things");
	return share;
}
