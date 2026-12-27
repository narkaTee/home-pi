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

## Development

See the [development guide](DEVELOPMENT.md) for local setup, tests, and CI. For testing the Home Assistant apps, see the [HAOS development VM guide](dev/README.md#haos-development-vm).

## License

Home Pi is licensed under the [MIT License](LICENSE).
