# Standalone pi-server

From the repository root:

```sh
podman build -f apps/pi-server/Dockerfile -t pi-server .
mkdir -p pi-data
podman run --rm -p 127.0.0.1:8099:8099 -v "$PWD/pi-data:/data:Z" pi-server
```

Open http://127.0.0.1:8099/. The standalone server uses an allow-all access policy. Do not expose it to untrusted clients.

`PI_SERVER_DATA_DIR` selects the data directory (default `/data`; `PI_AGENT_DIR` is accepted as a fallback). `PI_SERVER_CWD` selects the Pi working directory (default: process working directory). The data directory contains:

- `shared/auth.json` and `shared/models.json` for shared credentials and models.
- `shared/settings.json` for shared `defaultProvider` and `defaultModel`.
- `profiles/<id>/profile.json` for profile identity and name.
- `profiles/<id>/settings.json`, `SYSTEM.md`, `extensions/` and other native Pi resources.

For each model default, Pi uses the first configured value from project settings, profile settings, then shared settings. If none is configured, Pi selects automatically. Only `defaultProvider` and `defaultModel` are read from shared settings; other entries have no global effect. Configure these defaults in the web interface under Shared provider configuration or edit the file directly. Changes affect new sessions.

The default profile has ID `default`. New profiles start with `defaultTools: []` and no profile extensions. The working directory is trusted, so Pi also loads project configuration and applicable context files. These may enable additional capabilities. Extensions execute with the server's privileges. Changes apply to new sessions.

`/api/profiles` supports profile creation and listing; `/api/profiles/:id` supports reading, renaming and deletion. `/api/profiles/:id/settings` reads or replaces native settings. The existing `/api/files` editor accesses shared credentials and models, shared model defaults as `shared-settings.json`, and the default profile's settings. Conversations and one-shot `/api/prompt` requests can select a profile with `profileId`; existing clients use `default`. The web interface provides profile management and a native settings editor. Its prompts are one-shot and do not retain conversation history.

Previous top-level configuration files are not migrated automatically. Move credentials and models into `shared/`, and transfer settings and prompts to the default profile.
