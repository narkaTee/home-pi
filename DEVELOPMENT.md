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
