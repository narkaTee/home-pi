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

The data directory defaults to `/data/agent` (or `./data` in standalone mode). At startup the app creates the `conversation` (Conversation) and `ai-task` (AI Task) profiles if missing, without overwriting existing profiles.

See [Pi Server profile configuration](../../packages/pi-server/README.md#configure-profiles) for the shared directory layout and settings precedence.

## Profile packages

Open **Settings**, select a profile, and use **Packages** to install, update, or remove native Pi packages. For example, install `npm:@narkatee/pi-web-tools` or `git:github.com/narkaTee/pi-web-tools`. The panel installs and removes packages in the workspace's `.pi/settings.json`, not in the profile JSON. It also lists packages declared in the profile's `settings.json`. Edit that JSON directly to add or remove a profile declaration. An update follows native Pi behavior and checks for matching packages in both scopes. Start a fresh session to load changed packages. Only install trusted packages: their code can access server credentials and anything the server can access.

For `pi-web-tools`, set **Brave Search API key** (`brave_search_api_key`) in the add-on configuration and restart to enable `web_search`. A directly supplied `BRAVE_SEARCH_API_KEY` environment variable takes precedence. `web_fetch` does not need the key. The key is process-wide, not scoped to the profile, and is not exposed through the profile editor.
