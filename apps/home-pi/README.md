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

The app stores Pi configuration in its persistent data directory. The conversation profile uses `profile.json`; provider credentials and model definitions are shared in `auth.json` and `models.json`. Tools and extensions are disabled.
