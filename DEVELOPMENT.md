# Development

## Shared credentials and settings

The helpers seed their shared configuration from `.local/pi-config/`:

- `auth.json` (required): Pi provider credentials.
- `models.json` (optional): Pi model and provider definitions.
- `settings.json` (optional): global model defaults. Only `defaultProvider` and `defaultModel` are used.

For example, configure the defaults in `.local/pi-config/settings.json`:

```json
{
  "defaultProvider": "anthropic",
  "defaultModel": "claude-sonnet-4-6"
}
```

Use a provider and model available to your Pi configuration.

The helpers will overwrite the files inside the environments they create without warning.
This is intentional to make iteration easier.


# Helpers

## Local development

Run `npm run dev` from the repository root to start the backend with `tsx watch` and the frontend with Vite. Open http://localhost:5173/. Alternatively, run `npm run dev:backend` and `npm run dev:frontend` separately.

The backend listens on `127.0.0.1:8099` and uses `.local/development/`. Each backend start copies shared files from `.local/pi-config/`; source-triggered restarts preserve the development copies. Profiles are seeded when absent. Each profile uses its own `profiles/<id>/workspace/` inside the data directory.

Overrides: `PI_SERVER_DATA_DIR`, `PI_SERVER_HOST`, `PORT` and `HOME_PI_PI_CONFIG`. Set `VITE_BACKEND_URL` if the backend is not at `http://127.0.0.1:8099`.

## Standalone server

Use [`dev/standalone/standalone`](dev/standalone/README.md) to rebuild and restart the standalone Podman container. It seeds development profiles and credentials from local files.

```sh
dev/standalone/standalone up
dev/standalone/standalone logs
dev/standalone/standalone stop
```

The server is available at http://127.0.0.1:8099/ by default. See the [standalone helper documentation](dev/standalone/README.md) for prerequisites, configuration and reset instructions.

## Home Assistant OS

Use [`dev/haos/haos`](dev/haos/README.md) to set up a local HAOS VM and sync the app into it.

```sh
dev/haos/haos setup 18.4
dev/haos/haos sync
dev/haos/haos logs
```

See the [HAOS helper documentation](dev/haos/README.md) for prerequisites, VM configuration and lifecycle commands.

## Home Assistant integration tests

The Home Pi integration tests live in `tests/components/home_pi/`, outside the files installed by the Marketplace.

## Lint and format

From the repository root, run `npm run lint` to fix lint and formatting for TypeScript and Python.
For only TypeScript, run `npm run check:biome`. For only Python, run `npm run lint:python`.
