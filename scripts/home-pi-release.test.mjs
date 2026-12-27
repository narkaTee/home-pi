import assert from "node:assert/strict";
import test from "node:test";
import { readReleaseMetadata } from "./home-pi-release.mjs";

const repo = "narkaTee/home-pi";
const image = "ghcr.io/narkatee/home-pi";
const manifest = `name: home-pi
version: "0.1.0"
image: ghcr.io/narkatee/home-pi
`;
const changelog = `# Changelog

## 0.1.0

- First release.

## 0.0.1

- Old notes.
`;

test("extracts only the current Home Pi release notes", () => {
	assert.deepEqual(readReleaseMetadata(manifest, changelog, repo), {
		image,
		version: "0.1.0",
		notes: "- First release.",
	});
});

test("rejects Unreleased headings even after the current version", () => {
	for (const heading of [
		"## Unreleased",
		"## [Unreleased]",
		"  ## unreleased",
	]) {
		assert.throws(
			() => readReleaseMetadata(manifest, `${changelog}\n${heading}`, repo),
			/Unreleased/,
		);
	}
});

test("rejects a missing, out-of-order or duplicate release heading", () => {
	for (const invalid of [
		changelog.replace("## 0.1.0", "## 0.2.0"),
		changelog.replace("## 0.1.0", "## 0.2.0\n\n## 0.1.0"),
		changelog.replace("## 0.0.1", "## 0.1.0"),
	]) {
		assert.throws(
			() => readReleaseMetadata(manifest, invalid, repo),
			/Expected exactly one/,
		);
	}
});

test("rejects empty notes, non-final versions, and a different image", () => {
	assert.throws(
		() =>
			readReleaseMetadata(
				manifest,
				changelog.replace("- First release.", ""),
				repo,
			),
		/empty/,
	);
	assert.throws(
		() =>
			readReleaseMetadata(
				manifest.replace("0.1.0", "0.1.0-rc.1"),
				changelog,
				repo,
			),
		/quoted release version/,
	);
	assert.throws(
		() =>
			readReleaseMetadata(
				manifest.replace(image, `${image}-candidate`),
				changelog,
				repo,
			),
		/Expected image/,
	);
});
