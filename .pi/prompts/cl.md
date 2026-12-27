---
description: Update app changelogs since the last release
---
Update the app changelogs directly. This command takes no arguments. Review committed changes only.

## 1. Find the last release

```sh
git tag --merged HEAD --sort=-version:refname
```

Use the first final `vMAJOR.MINOR.PATCH` tag as the base. Replace `v0.1.0` in the examples below with that tag. If there is no release tag, use `HEAD` instead of the range and summarize the first release.

## 2. List the commit subjects

```sh
git log --oneline v0.1.0..HEAD
```

Use Conventional Commit subjects as clues, not as rules for what to include.

## 3. Check each commit individually

For each commit listed in step 2, replace `COMMIT` with its hash and run:

```sh
git show --format= --name-status --diff-merges=first-parent COMMIT
```

Review only the paths listed for that commit. Paths under `apps/` and `packages/` identify the components it directly touched. Consider downstream app impact for shared paths without expanding the review to unrelated files.

## 4. Review integration commits if the submodule changed

```sh
git show --format= --diff-merges=first-parent --submodule=log COMMIT -- ha-integration
```

Run this only for a commit that lists `ha-integration` in step 3. Report gaps if the recorded range is unavailable. Do not edit submodule files.

## 5. Update the affected `Unreleased` sections

- `apps/home-pi/CHANGELOG.md`: Home Pi app setup, upgrades, Ingress, settings, profiles, sessions, packages, and Home Assistant integration compatibility.
- `apps/home-pi-roam/CHANGELOG.md`: local Roam app setup, the bundled Home Pi Profiles plugin, and Assist pairing or behavior.
- Include shared or integration changes only where users of the app are affected. If both apps are affected, describe the impact separately in each. Do not create other changelogs.
- Add `## Unreleased` above numbered releases if it is missing. Edit only this section and leave renaming to the release process.
- Use short, flat Markdown bullets about what changes for users. Group related commits, skip internal work with no user impact, and put breaking changes or required upgrade steps first. Explain who is affected and what to do.
- Keep accurate entries, revise stale ones, and avoid duplicates on reruns. Leave a changelog unchanged if there is nothing to add or correct.

## 6. Report the result

State the range reviewed, which changelogs changed, and anything you could not verify. Do not change versions, stage files, commit, tag, push, or publish.
