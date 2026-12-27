# Home Pi

Run [Pi](https://pi.dev/) on Home Assistant OS. Open its web interface from Home Assistant to chat, pick up a saved session, or configure a profile for a new job.

## What you can do

- **Chat in your browser.** Start a session from Home Assistant and return to it later.
- **Give each job its own profile.** Each profile has its own instructions, tools, extensions, and workspace. Profiles can share provider credentials and model definitions while using different models.
- **Use native Pi packages.** Install and update packages from the web interface, or bring over the settings and extensions you already use with Pi.

## Connect it to Home Assistant

The app runs Pi and provides the web interface. You can use it without the integration. Add the separate [Home Pi integration](https://github.com/narkaTee/home-pi-integration) when you want to use your profiles in Assist or automations.

- **Assist:** Talk to Pi through your Home Assistant voice assistant. You can also enable control of devices you’ve exposed to Assist.
- **AI Tasks:** Generate text or structured data in an automation, or create images with a compatible model.

For example, give your Assist profile instructions to keep spoken replies short. Give a separate automation profile a model that accepts images, then use it to turn a camera snapshot into a short notification. Both profiles can share credentials without sharing prompts or workspaces.

## Get started

Start the app, select **Open Web UI**, and configure a provider and model. See the **Documentation** tab for setup, package management, and troubleshooting.
