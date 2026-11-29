# home-pi app

The Home Assistant app composes the workspace packages. Its conversation API is unauthenticated on the internal network; any reachable peer can send prompts. The configuration editor uses ingress administrator checks and the app requests broad Home Assistant Core API access for those checks. Do not publish the internal port to an untrusted network.

## Development

From the repository root with Node.js 24:

```sh
npm ci
npm run build
cd apps/home-pi
HOME_PI_STANDALONE=1 npm run dev
```

Open http://127.0.0.1:8099/. From the repository root, `npm run check` and `npm test` run the workspace checks. For the HAOS development VM, `dev/haos/haos sync` stages the workspace packages and builds the app with Supervisor. Copying only this app directory is not sufficient for a Supervisor build.

The data directory defaults to `/data/agent` (or `./data` in standalone mode), configurable with `HOME_PI_AGENT_DIR`. It contains `shared/auth.json`, `shared/models.json` and optional `shared/settings.json` for global `defaultProvider` and `defaultModel`, plus `profiles/<id>/profile.json` and native Pi configuration such as `settings.json`, `SYSTEM.md`, and `extensions/`. The default profile has ID `default`. New profiles start with `defaultTools: []` and no profile extensions.

`HOME_PI_CWD` selects the Pi working directory and defaults to the process working directory. The workspace is trusted: Pi can load project settings, extensions and applicable `AGENTS.md` files, which may enable capabilities. Extensions run with the server's privileges. Project settings override profile settings, which override shared model defaults. Other fields in shared settings have no global effect. Configuration changes apply to new sessions.

This layout does not automatically migrate the previous top-level configuration files. Move credentials and models into `shared/`, and transfer model settings and prompts into the default profile before using existing configurations.
