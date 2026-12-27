# Development

Run `git submodule update --init --recursive` to initialize the Home Assistant integration, then run `npm ci` from the repository root to install the JavaScript dependencies. See the [dev helper guide](dev/README.md) to configure and run the local backend and web UI, the standalone container, or the HAOS VM.

## Tests

- `npm test` runs all workspace and dev helper JavaScript suites in parallel. No build is required.
- `npm test -w @home-pi/pi-server` runs just the Pi server package suite. Use the same command with any other workspace name to run its suite.
- `npm run test:dev` runs just the dev helper suite.
- `npm run build` builds the workspace and checks TypeScript separately.
- Run Home Assistant integration tests from `ha-integration/`. See the [integration development guide](ha-integration/DEVELOPMENT.md).

## Home Assistant app CI

The [CI workflow](.github/workflows/ci.yaml) runs the same checks on pull requests, pushes to `main`, and the merge queue. It builds and smoke tests the Home Pi image with Docker in parallel on native `amd64` and `arm64` runners. It does not publish images. The [app lint workflow](.github/workflows/app-lint.yaml) follows the Home Assistant example by discovering apps and running the upstream linter once per app.

CI fails if the checked-in protocol code or copied fixtures are stale, including files in the `ha-integration` submodule. Run `npm run generate -w @home-pi/protocol` to regenerate them, then commit the outputs and update the submodule pointer when it changes.

Run the app-specific checks from the repository root:

```sh
npm run check -w @home-pi/protocol
podman build -f apps/home-pi/Dockerfile -t localhost/home-pi:ci .
./scripts/smoke-home-pi-image localhost/home-pi:ci
```

The smoke test checks startup, rejection of a request outside Ingress, default profiles, persistence across container starts, graceful shutdown, and the bundled UI. It does not replace testing an install or upgrade from the Apps store on HAOS.

## Brand artwork

The shared Home Pi SVG in `assets/` is the source for all app and integration icons and logos.

**Requirements:**
- Initialized `ha-integration` submodule
- ImageMagick 7 or later
- DejaVu Sans Bold font

Run `./scripts/generate-brand-assets` from the repository root to regenerate the PNGs for both apps and the integration. Edit the SVG, not the generated PNGs.

## Lint and format

Run `npm run lint` to lint and format the JavaScript and TypeScript workspace with Biome. Run `npm run lint:python` to check Python lint, formatting, and types in `ha-integration/` without changing files.
