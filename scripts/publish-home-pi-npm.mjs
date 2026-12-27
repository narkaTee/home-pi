import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { npmPackageNames, npmWorkspaces } from "./home-pi-npm-packages.mjs";

const registry = "https://registry.npmjs.org/";
const visibilityTimeout = 5 * 60_000;
const transientRegistryError =
	/^(?:E408|E429|E5\d\d|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|FETCH_ERROR)$/;

function runNpm(args, { publish = false } = {}) {
	const result = spawnSync(
		"npm",
		[...args, "--registry", registry, "--no-workspaces"],
		{
			encoding: "utf8",
			stdio: publish ? "inherit" : ["ignore", "pipe", "pipe"],
		},
	);
	if (result.error) throw result.error;
	return result;
}

function registryIntegrity(npm, spec) {
	const result = npm([
		"view",
		spec,
		"dist.integrity",
		"--json",
		"--prefer-online",
		"--fetch-retries=0",
		"--fetch-timeout=10000",
	]);
	let response;
	try {
		response = JSON.parse(result.stdout);
	} catch {
		// A transport or CLI error is not evidence that the version is missing.
	}
	if (result.status !== 0) {
		const code = response?.error?.code;
		if (code === "E404") return { state: "missing", reason: "not visible" };
		if (transientRegistryError.test(code ?? "")) {
			return { state: "transient", reason: `npm view returned ${code}` };
		}
		throw new Error(
			`${spec}: npm view failed${code ? ` (${code})` : ""}. ${result.stderr?.trim() ?? ""}`,
		);
	}
	assert.match(
		response ?? "",
		/^sha512-[A-Za-z0-9+/]+={0,2}$/,
		`${spec}: missing or invalid registry integrity`,
	);
	return { state: "visible", integrity: response };
}

function verifyIntegrity(spec, expected, actual) {
	if (actual !== expected) {
		throw new Error(
			`Refusing to use ${spec}: npm has a different tarball (expected ${expected}, found ${actual}).`,
		);
	}
}

export async function publishHomePiNpm(
	version,
	directory,
	{
		npm = runNpm,
		wait = setTimeout,
		now = () => performance.now(),
		timeoutMs = visibilityTimeout,
	} = {},
) {
	assert.match(
		version ?? "",
		/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/,
		"Expected a final release version.",
	);
	assert.ok(
		directory,
		"Expected the directory containing the verified npm tarballs.",
	);
	const artifacts = await Promise.all(
		npmWorkspaces.map(async (workspace, index) => {
			const file = resolve(directory, `home-pi-${workspace}-${version}.tgz`);
			const sha512 = createHash("sha512")
				.update(await readFile(file))
				.digest("base64");
			return {
				file,
				spec: `${npmPackageNames[index]}@${version}`,
				integrity: `sha512-${sha512}`,
			};
		}),
	);

	// Preflight all packages before publishing any, so a known conflict cannot leave half a release.
	const pending = artifacts.filter(({ spec, integrity }) => {
		const lookup = registryIntegrity(npm, spec);
		if (lookup.state === "missing") return true;
		if (lookup.state === "transient") {
			throw new Error(
				`${spec}: cannot determine whether it is already published (${lookup.reason}).`,
			);
		}
		verifyIntegrity(spec, integrity, lookup.integrity);
		console.log(`${spec} is already published with matching integrity.`);
		return false;
	});
	// npm accepts the tarballs without resolving their dependencies. Submit the full batch before polling.
	for (const { spec, file } of pending) {
		const result = npm(
			[
				"publish",
				file,
				"--access",
				"public",
				"--tag",
				"latest",
				"--ignore-scripts",
			],
			{ publish: true },
		);
		if (result.status !== 0) throw new Error(`${spec}: npm publish failed.`);
		console.log(`npm accepted ${spec}; waiting for the public registry.`);
	}

	let unverified = pending;
	const deadline = now() + timeoutMs;
	let interval = 5000;
	while (unverified.length) {
		const waiting = [];
		unverified = unverified.filter(({ spec, integrity }) => {
			const lookup = registryIntegrity(npm, spec);
			if (lookup.state !== "visible") {
				waiting.push(`${spec} (${lookup.reason})`);
				return true;
			}
			verifyIntegrity(spec, integrity, lookup.integrity);
			console.log(`${spec} published and verified.`);
			return false;
		});
		if (!unverified.length) break;
		const remaining = deadline - now();
		if (remaining <= 0) {
			throw new Error(
				`Timed out waiting for npm registry verification after ${Math.round(timeoutMs / 1000)}s: ${waiting.join(", ")}. Re-run failed jobs once the versions are visible.`,
			);
		}
		console.log(`Waiting for npm registry verification: ${waiting.join(", ")}`);
		await wait(Math.min(interval, remaining));
		interval = Math.min(interval * 2, 20_000);
	}
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	await publishHomePiNpm(process.argv[2], process.argv[3]);
}
