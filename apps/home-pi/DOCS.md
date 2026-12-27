# Home Pi documentation

## Install and start

The web interface requires Supervisor 2026.10.4 or later and a Home Assistant administrator account.

1. In Home Assistant OS, go to **Settings → Apps → Install app**. Open the menu and choose **Repositories**.
2. Add `https://github.com/narkaTee/home-pi`, select **home-pi**, and install it. This requires a published app image.
3. Start the app and select **Open Web UI**. Sign in to Home Assistant as an administrator to use the app.

## Configure a profile

1. In the Home Pi web interface, open **Settings → Providers**. Configure your credentials and a default provider and model, or use a provider that is already configured.
2. Open **Settings → Profiles** and select a profile. The app creates **Conversation** (`conversation`) and **AI Task** (`ai-task`) if they are missing. It does not overwrite existing profiles.
3. Set the profile's model and instructions as needed, then start a new session to try it. Changes to settings apply to new sessions.

Provider credentials and model definitions are shared. Profile settings and workspaces are separate. See [Pi Server profile configuration](https://github.com/narkaTee/home-pi/blob/main/packages/pi-server/README.md#configure-profiles) for the directory layout and model defaults. Home Pi stores its data under `/data/agent`.

## Connect to Home Assistant

Install the separate [Home Pi integration](https://github.com/narkaTee/home-pi-integration#installation) for Assist or AI Tasks. Follow the [integration configuration guide](https://github.com/narkaTee/home-pi-integration#configuration) and select the **Home Pi** backend. Use the app's internal address on port `8099`, not the browser URL opened by Home Assistant.

Select an existing profile when adding a conversation agent or AI Task. Image generation requires a profile with an image generation model. You do not need to publish the app port.

### Enable Assist device control

In Home Pi, open **Settings → Server → Tool Bridge** and select **Copy token**. Paste it into the **Assist bridge token** field when adding or reconfiguring the Home Pi integration. Leave the field blank during initial setup if you only want text conversation. Then select your Home Pi conversation agent in Assist and expose the devices you want it to control.

Home Pi generates and saves a token automatically. Use **Rotate token** to replace it, then copy the new token into the integration. Rotation leaves open connections alone. New bridge connections require the new token.

## Install Pi packages

In the Home Pi web interface, open **Settings → Profiles**, select a profile, and open **Packages**. The panel installs and removes packages in the workspace's `.pi/settings.json`. To add or remove a package declared at the profile level, edit the profile's `settings.json`. Updates check both scopes. Start a new session after changing packages.

## Configure extension environment variables

In the Home Pi web interface, open **Settings → Server → Environment** to set variables for extensions. They are shared by all profiles.

## App log level

On the Home Pi app page, open **Configuration** and choose a **Log level**. The default is **info**. Save and restart the app to apply your change, then view the output in the **Log** tab.

- **error:** Startup failures and unexpected server errors.
- **warning:** Errors and recoverable problems, such as invalid options.
- **info:** Warnings, the app version at startup, and data migrations when they happen.
- **debug:** Adds diagnostics for connection checks.

## Troubleshooting

- If the web interface does not open, check that the app is running and that you are signed in as an administrator. Look in the app's **Log** tab for startup errors.
- If the integration cannot connect, check that it uses the app's internal address rather than the browser URL. Keep the port private.
- If a profile cannot run a task, check its provider credentials and model. The selected model must support the requested operation.

Report issues in the [Home Pi repository](https://github.com/narkaTee/home-pi/issues). Home Pi is licensed under the [MIT License](https://github.com/narkaTee/home-pi/blob/main/LICENSE).
