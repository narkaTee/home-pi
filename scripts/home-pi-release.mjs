import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function readReleaseMetadata(manifest, changelog, repository) {
	const images = [...manifest.matchAll(/^image:[\t ]*(.+?)[\t ]*$/gm)];
	const versions = [...manifest.matchAll(/^version:[\t ]*(.+?)[\t ]*$/gm)];
	const image = `ghcr.io/${repository.toLowerCase()}`;
	const version = versions[0]?.[1].match(
		/^"((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2})"$/,
	)?.[1];
	if (versions.length !== 1 || !version) {
		throw new Error(
			'Expected a quoted release version such as "0.1.0" in apps/home-pi/config.yaml.',
		);
	}
	if (images.length !== 1 || images[0][1] !== image) {
		throw new Error(`Expected image: ${image} in apps/home-pi/config.yaml.`);
	}

	const contents = changelog.replaceAll("\r\n", "\n");
	if (!contents.startsWith("# Changelog\n")) {
		throw new Error("Expected # Changelog in apps/home-pi/CHANGELOG.md.");
	}
	const sections = [...contents.matchAll(/^ {0,3}##[\t ]+(.+?)[\t ]*$/gm)];
	if (sections.some((section) => /^\[?unreleased\b/i.test(section[1]))) {
		throw new Error(
			"Finalize the Unreleased section in apps/home-pi/CHANGELOG.md before releasing.",
		);
	}
	if (
		sections[0]?.[1] !== version ||
		sections.filter((section) => section[1] === version).length !== 1
	) {
		throw new Error(
			`Expected exactly one ## ${version} as the first release heading in apps/home-pi/CHANGELOG.md.`,
		);
	}
	const notes = contents
		.slice(sections[0].index + sections[0][0].length, sections[1]?.index)
		.trim();
	if (!notes) throw new Error(`The ${version} changelog section is empty.`);
	return { image, version, notes };
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	const { GITHUB_OUTPUT, GITHUB_REPOSITORY, RUNNER_TEMP } = process.env;
	if (!GITHUB_OUTPUT || !GITHUB_REPOSITORY || !RUNNER_TEMP) {
		throw new Error("Set GITHUB_OUTPUT, GITHUB_REPOSITORY, and RUNNER_TEMP.");
	}
	const [manifest, changelog] = await Promise.all([
		readFile("apps/home-pi/config.yaml", "utf8"),
		readFile("apps/home-pi/CHANGELOG.md", "utf8"),
	]);
	const { image, version, notes } = readReleaseMetadata(
		manifest,
		changelog,
		GITHUB_REPOSITORY,
	);
	const dir = join(RUNNER_TEMP, "home-pi-release");
	await mkdir(dir, { recursive: true });
	await writeFile(join(dir, "notes.md"), `${notes}\n`);
	await writeFile(GITHUB_OUTPUT, `version=${version}\nimage=${image}\n`, {
		flag: "a",
	});
}
