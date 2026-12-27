# Development

Run `git submodule update --init --recursive` to initialize the Home Assistant integration, then run `npm ci` from the repository root to install the JavaScript dependencies. See the [dev helper guide](dev/README.md) to configure and run the local backend and web UI, the standalone container, or the HAOS VM.

## Packages overview

| Package | Responsibility |
| --- | --- |
| [`packages/pi-runtime`](packages/pi-runtime/) | Creates native Pi sessions based on profile definitions and integrates with the Pi SDK. |
| [`packages/pi-server`](packages/pi-server/) | Provides the HTTP and WebSocket API for profiles, packages, and sessions. It uses `pi-runtime` and leaves frontend hosting to the apps. |
| [`packages/pi-web`](packages/pi-web/) | Builds the browser interface as static assets and connects to pi-server. |
| [`apps/home-pi`](apps/home-pi/) | Composes the server and frontend for the Home Assistant app. |
| [`apps/pi-server`](apps/pi-server/) | Runs the shared server and frontend as a standalone app. |
| [`apps/home-pi-roam`](apps/home-pi-roam/) | Runs Pi Roam with the bundled Home Pi Profiles plugin in the HAOS development VM. |
| [`packages/pi-roam-home-pi-profiles`](packages/pi-roam-home-pi-profiles/) | Adds profiles to Pi Roam that can serve as Home Assistant Assist conversation agents. |
| [Home Pi integration](https://github.com/narkaTee/home-pi-integration) | Connects Home Assistant to Home Pi for Assist and AI Tasks, or to Pi Roam for Assist conversations only. |

### Core design goals

The general purpose components (`pi-runtime`, `pi-server`, and `pi-web`) do not depend on Home Assistant. They can be used together or independently. `pi-runtime` exposes native Pi SDK sessions by design.

Home Assistant components:

- **home-pi app:** Composes pi-server and pi-web and owns Home Assistant-specific customizations.
- **[Home Pi Roam app](apps/home-pi-roam/):** Packages Pi Roam and the Home Pi Profiles plugin as an experimental Home Assistant app.
- **[Home Pi Profiles plugin](packages/pi-roam-home-pi-profiles/):** Lets Assist use a profile from the bundled or standalone Pi Roam instance. Roam does not support AI Tasks.
- **[home-pi integration](https://github.com/narkaTee/home-pi-integration):** Connects Home Assistant to the Home Pi app, standalone Pi Server, or a paired Pi Roam profile.

## Tests

- `npm test` runs all workspace and dev helper JavaScript suites through `scripts/test-workspaces.mjs`. It runs them in parallel locally and limits CI to two suites at a time. No build is required.
- `npm test -w @home-pi/pi-server` runs just the Pi server package suite. Use the same command with any other workspace name to run its suite.
- `npm run test:dev` runs just the dev helper suite.
- `npm run build` builds the workspace and checks TypeScript separately.
- Run Home Assistant integration tests from `ha-integration/`. See the [integration development guide](ha-integration/DEVELOPMENT.md).

## Home Assistant app development

### Home Pi

Use the [HAOS development VM](dev/README.md#haos-development-vm) to exercise Ingress and the integration. For local work without Supervisor, use the [standalone development helper](dev/README.md#standalone-container) instead.

To build the image from the repository root, run `podman build -f apps/home-pi/Dockerfile -t home-pi:local .`. The app serves the bundled server and frontend. The Pi SDK stays external and is installed through `@home-pi/pi-runtime` using the root lockfile.

The Home Assistant app uses `/data/agent` and port `8099`. The container prepares that directory at startup, then runs Node as the image's unprivileged `node` user. The startup script does not change ownership outside the app's data directory.

### Home Pi Roam

Use [`dev/haos sync-roam`](dev/README.md#pi-roam-in-the-haos-development-vm) to deploy the app to the local HAOS VM. Roam runs as an unprivileged user without the Supervisor token.

The image loads bundled plugins from `plugins/` as required by Roam's device policy. Rebuild the app to update them. The pinned Roam runtime and lockfile live under `apps/home-pi-roam/runtime/`. The build stages the profiles plugin outside the development workspace and installs dependencies at build time, not startup.

To stage a build without deploying, run `node dev/helpers/haos-app-context.ts BUILD_CONTEXT home-pi-roam-dev`. Development staging uses a tarball of the workspace protocol. For production staging, use `home-pi-roam` instead. It uses the same Dockerfile but keeps the exact npm dependency on `@home-pi/protocol`, which must be published before the image is built.

Run `npm run check -w home-pi-profiles` and `npm test -w home-pi-profiles` to check the plugin. Its integration test stages the protocol as a real package directory because Roam does not load it through a workspace symlink.

## Home Assistant app CI

The [CI workflow](.github/workflows/ci.yaml) runs the same checks on pull requests, pushes to `main`, and the merge queue. It builds and smoke tests the Home Pi image on native `amd64` and `arm64` runners using the [same local action](.github/actions/home-pi-build-and-smoke/action.yaml) as the candidate workflow. CI does not publish images. The [app lint workflow](.github/workflows/app-lint.yaml) follows the Home Assistant example by discovering apps and running the upstream linter once per app.

CI fails if the checked-in protocol code or copied fixtures are stale, including files in the `ha-integration` submodule. Run `npm run generate -w @home-pi/protocol` to regenerate them, then commit the outputs and update the submodule pointer when it changes.

Run the app-specific checks from the repository root:

```sh
npm run check -w @home-pi/protocol
podman build -f apps/home-pi/Dockerfile -t localhost/home-pi:ci .
./scripts/smoke-home-pi-image localhost/home-pi:ci
```

The smoke test checks startup, rejection of a request outside Ingress, default profiles, persistence across container starts, graceful shutdown, and the bundled UI. It does not replace testing an install or upgrade from the Apps store on HAOS.

## Home Pi release candidates

1. In GitHub Actions, run [Home Pi candidate](.github/workflows/home-pi-candidate.yaml) against the branch or tag containing the commit you want to test. The workflow reads the release version from `apps/home-pi/config.yaml` and passes the Supervisor labels to the shared build and smoke action. Each runner builds and smoke tests its local image before logging in and pushing that same image.
2. After both jobs pass, the workflow publishes the tested images as a multi-architecture candidate in `ghcr.io/narkatee/home-pi-candidate`. The run summary records the source commit, the version alias for the test store, and the exact manifest digest. Make the candidate package public before testing anonymous pulls from Supervisor.
3. In a test app repository, point the Home Pi manifest's `image` at the candidate package and keep `version` unchanged. Install through the Home Assistant app store and verify Ingress and persistence. The version alias moves when a new candidate is published for the same version, so record which workflow run and digest you verified.
4. Promote that exact manifest to `ghcr.io/narkatee/home-pi:<version>` without rebuilding. This is manual. Verify the release tag is publicly pullable before exposing the matching manifest on the public app store branch. The candidate workflow does not publish npm packages, Pi Roam, or the release image.

## Brand artwork

The shared Home Pi SVG in `assets/` is the source for all app and integration icons and logos.

**Requirements:**
- Initialized `ha-integration` submodule
- ImageMagick 7 or later
- DejaVu Sans Bold font

Run `./scripts/generate-brand-assets` from the repository root to regenerate the PNGs for both apps and the integration. Edit the SVG, not the generated PNGs.

## Lint and format

Run `npm run lint` to lint and format the JavaScript and TypeScript workspace with Biome. Run `npm run lint:python` to check Python lint, formatting, and types in `ha-integration/` without changing files.
