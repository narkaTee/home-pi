# home-pi-roam

Runs Pi Roam alongside the original [home-pi app](../home-pi/) in the local HAOS development VM. It supports text conversations through Home Pi Profiles. AI Tasks are not runnable yet.

## Run it

Start the [HAOS development VM](../../dev/README.md#pi-roam-in-the-haos-development-vm) and run `dev/haos sync-roam`. Restart an already running VM if the helper asks.

For first sign-in, open the one-time owner link in the app's **Log** tab. After that, use **Open Web UI** in Home Assistant or visit [http://127.0.0.1:18799/](http://127.0.0.1:18799/). Open Home Assistant through `http://127.0.0.1:18123/` so its **Open Web UI** button uses the same hostname.

The dev helper maps container port `8799` to guest port `18799`. QEMU forwards that guest port to `127.0.0.1:18799` on your machine, and the container passes bytes unchanged to Roam's loopback listener. There is no Ingress, TLS proxy, or SSH tunnel. The app does not publish a guest port until the dev helper configures it. Do not publish this port on LAN-facing HAOS installations.

Roam's instance and vault data persist under `/data/state`. The app runs Roam as an unprivileged user without the Supervisor token.

## Bundled plugins

The image loads bundled plugins from `plugins/` as required by Roam's device policy. Rebuild the app to update them.

[Home Pi Profiles](plugins/profiles/) adds the **Home Pi Profile** kind. In Roam, open **Global Settings → New here → Home Pi Profile**, name it, and configure it in Settings using Roam's providers. You can also create it in an existing workspace. The plugin supports profile-scoped invitations and verification, and runs conversations with HA Assist tools. AI Tasks are not runnable yet.

The pinned npm runtime and lockfile live under `runtime/`, separate from the original Home Pi workspace.
