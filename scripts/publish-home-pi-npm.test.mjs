import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";
import { npmWorkspaces } from "./home-pi-npm-packages.mjs";
import { publishHomePiNpm } from "./publish-home-pi-npm.mjs";

const version = "0.1.0";
const specs = npmWorkspaces.map((name) => `@home-pi/${name}@${version}`);

async function fixture(t) {
	const directory = await mkdtemp(join(tmpdir(), "home-pi-test-publish-"));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const integrity = new Map();
	for (const [index, spec] of specs.entries()) {
		const bytes = `test tarball: ${spec}`;
		await writeFile(
			join(directory, `home-pi-${npmWorkspaces[index]}-${version}.tgz`),
			bytes,
		);
		integrity.set(
			spec,
			`sha512-${createHash("sha512").update(bytes).digest("base64")}`,
		);
	}
	const registry = new Map();
	const published = [];
	const views = [];
	const failures = new Map();
	const unpropagated = new Set();
	const waits = [];
	const npm = ([command, arg, ...flags], { publish = false } = {}) => {
		if (command === "view") {
			views.push(arg);
			assert.equal(publish, false);
			if (failures.has(arg)) return failures.get(arg);
			if (unpropagated.delete(arg) || !registry.has(arg)) {
				return {
					status: 1,
					stdout: JSON.stringify({ error: { code: "E404" } }),
				};
			}
			return { status: 0, stdout: JSON.stringify(registry.get(arg)) };
		}
		assert.equal(command, "publish");
		assert.equal(publish, true);
		assert.deepEqual(flags, [
			"--access",
			"public",
			"--tag",
			"latest",
			"--ignore-scripts",
		]);
		const index = npmWorkspaces.findIndex(
			(name) => basename(arg) === `home-pi-${name}-${version}.tgz`,
		);
		assert.ok(index >= 0, `Unexpected tarball ${arg}`);
		const spec = specs[index];
		assert.ok(!registry.has(spec), `Tried to overwrite ${spec}`);
		published.push(spec);
		registry.set(spec, integrity.get(spec));
		unpropagated.add(spec);
		return { status: 0 };
	};
	const run = () =>
		publishHomePiNpm(version, directory, {
			npm,
			wait: async (ms) => {
				waits.push(ms);
			},
		});
	return { integrity, registry, published, views, failures, waits, run };
}

test("publishes verified files in dependency order and waits for registry visibility", async (t) => {
	const { published, registry, integrity, views, waits, run } =
		await fixture(t);
	await run();
	assert.deepEqual(views.slice(0, specs.length), specs);
	assert.deepEqual(published, specs);
	assert.deepEqual(registry, integrity);
	assert.equal(waits.length, specs.length);
});

test("skips published versions only when their integrity matches", async (t) => {
	const { registry, integrity, published, run } = await fixture(t);
	registry.set(specs[0], integrity.get(specs[0]));
	await run();
	assert.deepEqual(published, specs.slice(1));
	await run();
	assert.deepEqual(published, specs.slice(1));
});

test("detects conflicts before publishing any package", async (t) => {
	const { registry, integrity, published, run } = await fixture(t);
	registry.set(specs.at(-1), integrity.get(specs[0]));
	await assert.rejects(run, /different tarball/);
	assert.deepEqual(published, []);
});

test("does not treat an authorization error as a missing version", async (t) => {
	const { failures, published, run } = await fixture(t);
	failures.set(specs[0], {
		status: 1,
		stdout: JSON.stringify({ error: { code: "E401" } }),
	});
	await assert.rejects(run, /npm view failed/);
	assert.deepEqual(published, []);
});
