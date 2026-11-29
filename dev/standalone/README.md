# Standalone development container

Requires Podman. Run from the repository root:

```sh
dev/standalone/standalone up      # Rebuild and restart
dev/standalone/standalone status
dev/standalone/standalone logs
dev/standalone/standalone stop
dev/standalone/standalone reset   # Delete development data after confirmation
```

Open http://127.0.0.1:8099/. The server has no authentication and is bound to loopback.

Each `up` copies the available [shared configuration](../../DEVELOPMENT.md#shared-credentials-and-settings) into `.local/standalone/shared/`, overwriting matching files. `auth.json` is required; missing optional files leave existing copies unchanged. OAuth refreshes may rotate tokens, so use separate test credentials.

Profiles in `dev/standalone/profiles/<id>/` are copied only when absent. Each `profile.json` must contain the matching `id`.

Overrides: `HOME_PI_STANDALONE_DATA`, `HOME_PI_PI_CONFIG`, `HOME_PI_STANDALONE_PORT`, `HOME_PI_STANDALONE_NAME` and `HOME_PI_STANDALONE_IMAGE`. Use the same values for each command.
