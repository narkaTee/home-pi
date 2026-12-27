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
	const activity = [];
	const failures = new Map();
	const verificationFailures = new Map();
	const invisible = new Set();
	const unpropagated = new Set();
	const waits = [];
	let time = 0;
	const npm = ([command, arg, ...flags], { publish = false } = {}) => {
		if (command === "view") {
			activity.push([command, arg]);
			assert.equal(publish, false);
			if (failures.has(arg)) return failures.get(arg);
			const failure =
				registry.has(arg) && verificationFailures.get(arg)?.shift();
			if (failure) return failure;
			if (
				unpropagated.delete(arg) ||
				invisible.has(arg) ||
				!registry.has(arg)
			) {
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
		activity.push([command, spec]);
		registry.set(spec, integrity.get(spec));
		unpropagated.add(spec);
		return { status: 0 };
	};
	const run = (timeoutMs) =>
		publishHomePiNpm(version, directory, {
			npm,
			now: () => time,
			timeoutMs,
			wait: async (ms) => {
				waits.push(ms);
				time += ms;
			},
		});
	return {
		integrity,
		registry,
		published,
		activity,
		failures,
		verificationFailures,
		invisible,
		waits,
		run,
	};
}

test("submits the full batch in dependency order before polling", async (t) => {
	const { published, registry, integrity, activity, waits, run } =
		await fixture(t);
	await run();
	assert.deepEqual(activity.slice(0, specs.length * 2), [
		...specs.map((spec) => ["view", spec]),
		...specs.map((spec) => ["publish", spec]),
	]);
	assert.deepEqual(published, specs);
	assert.deepEqual(registry, integrity);
	assert.deepEqual(waits, [5000]);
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

test("retries transient registry errors during verification", async (t) => {
	const { verificationFailures, waits, run } = await fixture(t);
	verificationFailures.set(specs[0], [
		{ status: 1, stdout: JSON.stringify({ error: { code: "E503" } }) },
		{ status: 1, stdout: JSON.stringify({ error: { code: "E429" } }) },
	]);
	await run();
	assert.deepEqual(waits, [5000, 10000, 20000]);
});

test("reports a visibility timeout without calling it an integrity mismatch", async (t) => {
	const { invisible, published, waits, run } = await fixture(t);
	invisible.add(specs[0]);
	await assert.rejects(run(17000), (error) => {
		assert.match(
			error.message,
			/Timed out.*17s.*@home-pi\/protocol@0\.1\.0 \(not visible\)/,
		);
		assert.doesNotMatch(error.message, /different tarball|@home-pi\/pi-server/);
		return true;
	});
	assert.deepEqual(published, specs);
	assert.deepEqual(waits, [5000, 10000, 2000]);
});

test("rejects an integrity mismatch that appears after publishing", async (t) => {
	const { verificationFailures, integrity, published, run } = await fixture(t);
	verificationFailures.set(specs[0], [
		{ status: 0, stdout: JSON.stringify(integrity.get(specs[1])) },
	]);
	await assert.rejects(run, /different tarball/);
	assert.deepEqual(published, specs);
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
