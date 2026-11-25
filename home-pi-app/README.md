# home-pi app

Home Assistant app hosting Pi. The editor and prompt API require an administrator in HA mode. The app only accepts ingress connections from the Supervisor and queries Home Assistant Core for the ingress user's active administrator group on every API request. If verification fails, access is denied. This requires `homeassistant_api`, which grants the app broad Home Assistant administrator privileges. The implementation has not yet been verified on HAOS. Do not assume sidebar visibility alone protects access.

## Development

With Node.js 24, from this directory:

```sh
npm ci
HOME_PI_STANDALONE=1 npm run dev
```

Open http://127.0.0.1:8099/. Standalone mode binds to loopback and enables the editor. Configuration defaults to `./data`, or set `HOME_PI_AGENT_DIR`. Do not expose the development server. Configure credentials in `auth.json` and set `defaultProvider` and `defaultModel` in `settings.json`. No model is selected by default. Define custom models in `models.json` when needed.

Run `npm run check`, `npm test`, and `npm run build`. Each prompt uses a new in-memory session. The UI shows raw session messages and events, which may contain sensitive data. Pi tools and extensions remain disabled.

## Home Assistant

Copy this directory to Home Assistant's local apps directory, refresh the app store, and install the local app. Supervisor builds the image and persists `/data/agent`. Verify ingress and admin authorization using administrator and non-administrator accounts before entering credentials. This app and its Core API permission have not been tested on HAOS; use caution on production.
