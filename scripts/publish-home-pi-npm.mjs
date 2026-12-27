import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { npmPackageNames, npmWorkspaces } from "./home-pi-npm-packages.mjs";

const registry = "https://registry.npmjs.org/";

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
	]);
	let response;
	try {
		response = JSON.parse(result.stdout);
	} catch {
		// A transport or CLI error is not evidence that the version is missing.
	}
	if (result.status !== 0) {
		if (response?.error?.code === "E404") return undefined;
		throw new Error(`${spec}: npm view failed. ${result.stderr?.trim() ?? ""}`);
	}
	assert.match(
		response ?? "",
		/^sha512-[A-Za-z0-9+/]+={0,2}$/,
		`${spec}: missing or invalid registry integrity`,
	);
	return response;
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
	{ npm = runNpm, wait = setTimeout } = {},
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
		const actual = registryIntegrity(npm, spec);
		if (actual === undefined) return true;
		verifyIntegrity(spec, integrity, actual);
		console.log(`${spec} is already published with matching integrity.`);
		return false;
	});
	for (const { spec, file, integrity } of pending) {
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

		// The public registry may take a moment to serve a newly published version.
		let actual;
		for (let attempt = 0; attempt < 6; attempt++) {
			actual = registryIntegrity(npm, spec);
			if (actual !== undefined) break;
			if (attempt < 5) await wait(5000);
		}
		verifyIntegrity(spec, integrity, actual);
		console.log(`${spec} published and verified.`);
	}
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	await publishHomePiNpm(process.argv[2], process.argv[3]);
}
