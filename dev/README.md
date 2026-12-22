# Development helpers

See [Development](../DEVELOPMENT.md) for shared configuration and local development. The [HAOS helper](haos/README.md) has its own guide for now.

## Standalone container

Requires Node.js and Podman. Run from the repository root:

```sh
dev/standalone up      # Rebuild and restart
dev/standalone status
dev/standalone logs
dev/standalone stop
dev/standalone reset   # Delete development data after confirmation
```

Open http://127.0.0.1:8099/. The server has no authentication and is bound to loopback.

Each `up` copies [developer configuration](../DEVELOPMENT.md#developer-configuration) into `.local/standalone/`. Shared files and profile files supplied by the source overwrite matching files. Missing files leave existing copies unchanged, and sessions are not copied.

To smoke-test packages, install `npm:@narkatee/pi-web-tools` under **Settings → Packages** for one profile, then start a new session. `web_fetch` works without a key. For `web_search`, export `BRAVE_SEARCH_API_KEY` from your local secret store before running `dev/standalone up`. The helper forwards the variable by name; it does not put the value in profile settings or on the command line. The key is available to the whole container process.

Overrides: `HOME_PI_STANDALONE_DATA`, `HOME_PI_CONFIG_DIR`, `HOME_PI_STANDALONE_PORT`, `HOME_PI_STANDALONE_NAME` and `HOME_PI_STANDALONE_IMAGE`. Use the same values for each command.
