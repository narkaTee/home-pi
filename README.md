# Home Pi

> We have pi at home!

Run [Pi](https://pi.dev/) with a web interface and persistent profiles. Give each profile its own instructions, tools, extensions, and workspace.

Connect Home Pi to [Home Assistant](https://www.home-assistant.io/) to use Pi through Assist or generate text, structured data, and images in automations.

## How to run it

- **[Home Pi app](apps/home-pi/)**: The recommended option for Home Assistant OS. Install it from the Apps store and open its web interface from Home Assistant. Pair it with the integration to use Pi for Assist conversations and AI Tasks.
- **[Standalone Home Pi server](apps/pi-server/)**: Run Home Pi in a container outside Home Assistant OS. The standalone server is experimental and does not authenticate clients. Keep it accessible only to trusted clients.
- **Pi Roam (preview)**: Try the [Home Pi Roam app](apps/home-pi-roam/) or add the [Home Pi Profiles plugin](packages/pi-roam-home-pi-profiles/) to an existing [Pi Roam](https://pi.dev/roam) instance. This preview supports Assist conversations, but not AI Tasks.

To connect your chosen backend to Home Assistant, add the separate [Home Pi integration](https://github.com/narkaTee/home-pi-integration).

## Make it yours

Use separate profiles for different jobs. Give your Assist profile short, spoken replies and the tools it needs at home. Give an automation profile its own model and instructions for turning a camera snapshot into a notification.

In the Home Pi app and standalone server, each profile is a native Pi agent directory with its own workspace. Use the same `settings.json`, prompts, packages, and extensions you use with Pi. Provider credentials and model definitions can be shared across profiles.

Manage profiles and packages from the web interface. Only install extensions you trust: they run with the server’s permissions.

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
