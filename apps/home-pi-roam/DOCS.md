# Home Pi Roam documentation

## Local setup

This preview is for the local Home Assistant OS development VM. Do not publish the Roam port on a LAN-facing Home Assistant installation.

1. Prepare and start the [HAOS development VM](https://github.com/narkaTee/home-pi/blob/main/dev/README.md#pi-roam-in-the-haos-development-vm).
2. From the Home Pi checkout, run `dev/haos sync-roam`. Restart an already running VM if the helper asks.
3. Open Home Assistant at `http://127.0.0.1:18123/`. In the Home Pi Roam app, open the one-time owner link from the **Log** tab to sign in.
4. After sign-in, choose **Open Web UI** or open `http://127.0.0.1:18799/` directly.

The helper forwards port `18799` on your machine's loopback interface to Roam. This app does not use Home Assistant Ingress or provide a TLS proxy. Roam's instance and vault data persist under `/data/state`.

## Create a Home Pi Profile

In Pi Roam, go to **Global Settings → New here → Home Pi Profile**. Give the profile a name and configure a model from one of Roam's providers. You can also create the profile in an existing workspace.

## Connect to Assist

Install the separate [Home Pi integration](https://github.com/narkaTee/home-pi-integration#installation), choose the **Pi Roam** backend, and follow the [pairing instructions](https://github.com/narkaTee/home-pi-integration#pi-roam-pairing-preview). Home Assistant must be able to reach the address you enter.

This preview supports Assist conversations only. Use the [Home Pi app](https://github.com/narkaTee/home-pi/tree/main/apps/home-pi) for AI Tasks.

## Troubleshooting

- If the web interface does not open, check that the VM has been restarted since the Roam port forward was added and that `dev/haos sync-roam` completed.
- Use `127.0.0.1` for both the Home Assistant VM interface and Roam when opening them in your browser. Open the app's **Log** tab for first sign-in.

Report issues in the [Home Pi repository](https://github.com/narkaTee/home-pi/issues). Home Pi is licensed under the [MIT License](https://github.com/narkaTee/home-pi/blob/main/LICENSE).
