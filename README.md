# home-pi

We have pi at home!

[home-pi-roam](apps/home-pi-roam/) is a separate experimental Home Assistant app for testing Pi Roam and bundled plugins. The Home Pi integration can connect to it for conversation agents only. The configuration below applies to the original home-pi app.

## Configuration

home-pi aims for maximum Pi compatibility. Each profile is a native Pi agent directory with its own workspace. Home Pi adds profile identity and shared provider configuration. Pi handles settings, packages, and extension discovery as usual.

```text
<data>/
├── shared/                  # Provider credentials, model definitions, and model defaults
└── profiles/
    └── <id>/                # Pi agent directory for this profile, similar to ~/.pi/agent/
        ├── profile.json     # Home Pi profile identity
        ├── settings.json    # Native Pi profile settings
        ├── extensions/      # Profile extensions
        ├── sessions/        # Saved sessions
        └── workspace/       # Session working directory
            └── .pi/         # Optional native Pi project settings and extensions
```

Pi reads profile settings from the agent directory and project settings from the workspace’s `.pi/` directory. Each profile gets a separate working directory without introducing a Home Pi configuration format for Pi settings.

## Packages overview

| Package | Responsibility |
| --- | --- |
| [`packages/pi-runtime`](packages/pi-runtime/) | Creates native Pi sessions based on profile definitions and integrates with the Pi SDK. |
| [`packages/pi-server`](packages/pi-server/) | Provides the HTTP and WebSocket API for profiles, packages, and sessions. It uses `pi-runtime` and leaves frontend hosting to the apps. |
| [`packages/pi-web`](packages/pi-web/) | Builds the browser interface as static assets and connects to pi-server. |
| [`apps/home-pi`](apps/home-pi/) | Composes the server and frontend for the Home Assistant add-on. |
| [`apps/pi-server`](apps/pi-server/) | Runs the shared server and frontend as a standalone app. |
| [Home Pi integration](https://github.com/narkaTee/home-pi-integration) | Connects Home Assistant to the home-pi app or standalone pi-server container. Provides a conversation client and AI tasks for text, structured data, and image generation. |

### Core design goals

General purpose components do not depend on Home Assistant. They should be composable.

- **pi-runtime:** Creates Pi sessions using profile configuration. Exposes native Pi SDK sessions by design.
- **pi-server**
- **pi-web**

Home Assistant components:

- **home-pi app:** Composes pi-server and pi-web and owns Home Assistant-specific customizations.
- **[home-pi integration](https://github.com/narkaTee/home-pi-integration):** Connects Home Assistant to the home-pi app or standalone pi-server container and bridges Home Assistant Assist tools to pi-server.
