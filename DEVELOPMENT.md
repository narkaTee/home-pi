# Development

Run `git submodule update --init --recursive` to initialize the Home Assistant integration, then run `npm ci` from the repository root to install the JavaScript dependencies. See the [dev helper guide](dev/README.md) to configure and run the local backend and web UI, the standalone container, or the HAOS VM.

## Tests

- `npm test` runs all workspace and dev helper JavaScript suites in parallel. No build is required.
- `npm test -w @home-pi/pi-server` runs just the Pi server package suite. Use the same command with any other workspace name to run its suite.
- `npm run test:dev` runs just the dev helper suite.
- `npm run build` builds the workspace and checks TypeScript separately.
- Run Home Assistant integration tests from `ha-integration/`. See the [integration development guide](ha-integration/DEVELOPMENT.md).

## Lint and format

Run `npm run lint` to lint and format the JavaScript and TypeScript workspace with Biome. Run `npm run lint:python` to check Python lint, formatting, and types in `ha-integration/` without changing files.
