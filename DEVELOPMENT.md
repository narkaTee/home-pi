# Development

## Developer configuration

All development helpers read `.local/configs/` by default. Set `HOME_PI_CONFIG_DIR` to use another source directory. The source is separate from the runtime data in `.local/development/`, `.local/standalone/`, and the HAOS VM.

```text
.local/configs/
├── shared/
│   ├── auth.json
│   ├── models.json
│   └── settings.json
└── profiles/
    └── ai-task/
        ├── profile.json
        ├── settings.json
        └── SYSTEM.md
```

All shared files are optional. `auth.json` stores Pi provider credentials, `models.json` defines models and providers, and `settings.json` supplies `defaultProvider` and `defaultModel`. For example, set the defaults in `.local/configs/shared/settings.json`:

```json
{
  "defaultProvider": "anthropic",
  "defaultModel": "claude-sonnet-4-6"
}
```

Use a provider and model available to your Pi configuration.

Each source profile needs a `profile.json` with an `id` matching its directory and a nonempty `name`.

Each sync overwrites matching files supplied by the source, including profile settings edited in the web UI. It never deletes files missing from the source or copies saved sessions. Copies of `auth.json` can be overwritten, so use separate test credentials if an OAuth refresh might rotate a token you use elsewhere.

## Helpers

## Local development

Run `npm run dev` from the repository root to start the backend with `tsx watch` and the frontend with Vite. Open http://localhost:5173/. Alternatively, run `npm run dev:backend` and `npm run dev:frontend` separately.

The backend listens on `127.0.0.1:8099` and uses `.local/development/`. Each invocation of the backend helper syncs developer configuration. Restarts triggered by source changes do not reapply the config. Each profile uses its own `profiles/<id>/workspace/` inside the data directory.

Overrides: `PI_SERVER_DATA_DIR`, `PI_SERVER_HOST`, `PORT` and `HOME_PI_CONFIG_DIR`. Set `VITE_BACKEND_URL` if the backend is not at `http://127.0.0.1:8099`.

## Standalone server

Use [`dev/standalone/standalone`](dev/standalone/README.md) to rebuild and restart the standalone Podman container. It syncs developer configuration into the container's data directory.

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
