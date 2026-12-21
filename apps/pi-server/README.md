# Standalone pi-server

From the repository root:

```sh
podman build -f apps/pi-server/Dockerfile -t pi-server .
mkdir -p pi-data
podman run --rm -p 127.0.0.1:8099:8099 -v "$PWD/pi-data:/data:Z" pi-server
```

Open http://127.0.0.1:8099/. The standalone server uses an allow-all access policy. Do not expose it to untrusted clients.

`PI_SERVER_DATA_DIR` selects the data directory (default `/data`; `PI_AGENT_DIR` is accepted as a fallback). Each profile runs Pi from its own persistent `profiles/<id>/workspace/`; set `PI_SERVER_CWD` to explicitly use a single shared workspace for all profiles. The data directory contains:

- `shared/auth.json` and `shared/models.json` for shared credentials and models.
- `shared/settings.json` for shared `defaultProvider` and `defaultModel`.
- `profiles/<id>/profile.json` for profile identity and name.
- `profiles/<id>/settings.json`, `SYSTEM.md`, `extensions/` and other native Pi resources.

For each model default, Pi uses the first configured value from project settings, profile settings, then shared settings. If none is configured, Pi selects automatically. Only `defaultProvider` and `defaultModel` are read from shared settings; other entries have no global effect. Configure these defaults in the web interface under Shared provider configuration or edit the file directly. Changes affect new sessions.

The default profile has ID `default`. New profiles start with `defaultTools: []` and no profile extensions. The working directory is trusted, so Pi also loads project configuration and applicable context files. These may enable additional capabilities. Extensions execute with the server's privileges. Changes apply to new sessions.

Install and manage native Pi packages in **Settings → Packages**. The panel lists declarations from profile `settings.json` and workspace `.pi/settings.json`. Install and remove affect only the workspace. Edit the profile JSON directly to add or remove a profile declaration. Native Pi updates check both scopes for matching packages and respect pins. The panel accepts server-local paths only if `PI_PACKAGE_LOCAL_ROOT` is configured and the resolved path is inside that directory. For `npm:@narkatee/pi-web-tools`, pass `BRAVE_SEARCH_API_KEY` through the process environment to use Brave Search. That key is server-wide and is accessible to trusted extension code.

`/api/profiles` supports profile creation and listing; `/api/profiles/:id` supports reading, renaming and deletion. `/api/profiles/:id/settings` reads or replaces native settings. The existing `/api/files` editor accesses shared credentials and models, shared model defaults as `shared-settings.json`, and the default profile's settings. For settings writes, read the settings first and send the returned `ETag` as `If-Match`, including when writing the default profile via `/api/files/settings.json`. On HTTP `412`, reload settings before retrying a settings write. The package API lists both scopes at `GET /api/profiles/:id/packages`. `POST /api/profiles/:id/packages/install` (or `update` or `remove`) accepts `{ "source": "..." }` and returns `{ "packages": [...] }`. Package commands do not require a profile settings revision. Installs and removals target the workspace. Updates follow Pi's native matching across both scopes. Conversation endpoints are being replaced by the session WebSocket API.

Previous top-level configuration files are not migrated automatically. Move credentials and models into `shared/`, and transfer settings and prompts to the default profile.
