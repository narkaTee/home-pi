# Development

Run `npm ci` from the repository root to install the JavaScript dependencies. See the [dev helper guide](dev/README.md) to configure and run the local backend and web UI, the standalone container, or the HAOS VM.

## Tests

- `npm test` runs all workspace and dev helper JavaScript suites in parallel. No build is required.
- `npm test -w @home-pi/pi-server` runs just the Pi server package suite. Use the same command with any other workspace name to run its suite.
- `npm run test:dev` runs just the dev helper suite.
- `npm run build` builds the workspace and checks TypeScript separately.
- `uv run --locked pytest` runs the Home Assistant integration tests in `tests/components/home_pi/`, outside the files installed by the Marketplace.

## Lint and format

Run `npm run lint` to lint and format the workspace and type check Python. Use `npm run check:biome` for Biome only or `npm run lint:python` for Ruff and Pyright. Run `uv run --locked pyright` to type check the Home Pi integration and Python tests without changing files.
