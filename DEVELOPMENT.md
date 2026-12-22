# Development

Run `npm ci` from the repository root to install the JavaScript dependencies. See the [dev helper guide](dev/README.md) to configure and run the local backend and web UI, the standalone container, or the HAOS VM.

## Tests

- `npm test` builds the workspace and runs the web, server, app, and dev helper tests.
- `uv run --locked pytest` runs the Home Assistant integration tests in `tests/components/home_pi/`, outside the files installed by the Marketplace.

## Lint and format

Run `npm run lint` to fix lint and formatting for TypeScript and Python. Use `npm run check:biome` or `npm run lint:python` to run them separately.
