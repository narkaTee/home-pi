# home-pi app

The Home Assistant app composes the workspace packages. It trusts direct session WebSocket requests from the HA bridge gateway for the Assist integration. To enable native Assist tools, set the same `assist_bridge_token` in the app and the [Home Pi integration](https://github.com/narkaTee/home-pi-integration). Ingress WebSocket clients and the configuration editor require an administrator. Do not publish the app port.

## Development

From the repository root:

```sh
npm ci
npm run build
cd apps/home-pi
HOME_PI_STANDALONE=1 npm run dev
```

Open http://127.0.0.1:8099/. For the VM workflow, see the [HAOS dev helper](../../dev/README.md#haos-development-vm).

## Container build

Build from the repository root with `podman build -f apps/home-pi/Dockerfile -t home-pi:local .`. The image runs the bundled Home Pi server and serves the built frontend. The Pi SDK stays external and is installed through `@home-pi/pi-runtime` using the root lockfile, so Pi ships with its normal dependencies and assets.

## Configuration

The data directory defaults to `/data/agent` (or `./data` in standalone mode), configurable with `HOME_PI_AGENT_DIR`. It contains `shared/auth.json`, `shared/models.json` and optional `shared/settings.json` for global `defaultProvider` and `defaultModel`, plus `profiles/<id>/profile.json` and native Pi configuration such as `settings.json`, `SYSTEM.md`, and `extensions/`. At startup the app creates the `conversation` (Conversation) and `ai-task` (AI Task) profiles if missing. It does not overwrite existing profiles. New profiles start with `defaultTools: []` and no profile extensions.

Each profile runs Pi from its own persistent `profiles/<id>/workspace/` directory. The workspace is trusted: Pi can load its `.pi/settings.json`, `.pi/extensions/`, and applicable `AGENTS.md` files, which may enable capabilities. Extensions run with the server's privileges. Project settings override profile settings, which override shared model defaults. Other fields in shared settings have no global effect. Configuration changes apply to new sessions.

## Profile packages

Open **Settings**, select a profile, and use **Packages** to install, update, or remove native Pi packages. For example, install `npm:@narkatee/pi-web-tools` or `git:github.com/narkaTee/pi-web-tools`. The panel installs and removes packages in the workspace's `.pi/settings.json`, not in the profile JSON. It also lists packages declared in the profile's `settings.json`. Edit that JSON directly to add or remove a profile declaration. An update follows native Pi behavior and checks for matching packages in both scopes. Start a fresh session to load changed packages. Only install trusted packages: their code can access server credentials and anything the server can access.

For `pi-web-tools`, set **Brave Search API key** (`brave_search_api_key`) in the add-on configuration and restart to enable `web_search`. A directly supplied `BRAVE_SEARCH_API_KEY` environment variable takes precedence. `web_fetch` does not need the key. The key is process-wide, not scoped to the profile, and is not exposed through the profile editor.

Local package paths are disabled in the panel unless `PI_PACKAGE_LOCAL_ROOT` names an explicitly exposed directory inside the server environment. Use a server path within that directory, not a path on the browser's machine. This restriction is for the package installer, not a sandbox for trusted profile or workspace configuration.

This layout does not automatically migrate the previous top-level configuration files. Move credentials and models into `shared/`, and transfer model settings and prompts into the appropriate profile before using existing configurations.
