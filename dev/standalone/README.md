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

To smoke-test packages, install `npm:@narkatee/pi-web-tools` under **Settings → Packages** for one profile, then start a new session. `web_fetch` works without a key. For `web_search`, export `BRAVE_SEARCH_API_KEY` from your local secret store before running `dev/standalone/standalone up`. The helper forwards the variable by name; it does not put the value in profile settings or on the command line. The key is available to the whole container process.

Overrides: `HOME_PI_STANDALONE_DATA`, `HOME_PI_PI_CONFIG`, `HOME_PI_STANDALONE_PORT`, `HOME_PI_STANDALONE_NAME` and `HOME_PI_STANDALONE_IMAGE`. Use the same values for each command.
