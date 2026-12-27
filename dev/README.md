# Development helpers

Run these commands from the repository root.

## Developer configuration

The helpers read `.local/configs/` by default. Set `HOME_PI_CONFIG_DIR` to use another source directory. Keep this source separate from runtime data.

```text
.local/configs/
├── shared/
│   ├── auth.json
│   ├── models.json
│   └── settings.json
└── profiles/
    └── ai-task/
        ├── profile.json
        ├── settings.json
        └── SYSTEM.md
```

All shared files are optional. `auth.json` stores Pi provider credentials, `models.json` defines models and providers, and `settings.json` supplies `defaultProvider` and `defaultModel`. Each source profile needs a `profile.json` with an `id` matching its directory and a nonempty `name`.

Sync overwrites matching files supplied by the source, including settings edited in the web UI. It does not delete files missing from the source or copy saved sessions. Use separate test credentials if an OAuth refresh might rotate a token you use elsewhere.

## Local development

Run `npm run dev` to start the backend and web UI, then open http://localhost:5173/. To start them separately, use `npm run dev:backend` and `npm run dev:frontend`.

The backend listens on `127.0.0.1:8099` and syncs config into `.local/development/` at startup. Restarts triggered by source changes do not reapply the config.

Overrides: `PI_SERVER_DATA_DIR`, `PI_SERVER_HOST` and `PORT`. Set `VITE_BACKEND_URL` if the backend is not at `http://127.0.0.1:8099`.

## Standalone container

Requires Node.js and Podman.

```sh
dev/standalone up      # Rebuild and restart
dev/standalone status
dev/standalone logs
dev/standalone stop
dev/standalone reset   # Delete development data after confirmation
```

Open http://127.0.0.1:8099/. The server has no authentication and is bound to loopback.

Each `up` syncs config into `.local/standalone/`.

To smoke-test packages, install `npm:@narkatee/pi-web-tools` under **Settings → Packages** for one profile, then start a new session. `web_fetch` works without a key. For `web_search`, export `BRAVE_SEARCH_API_KEY` from your local secret store before running `dev/standalone up`. The helper forwards the variable by name; it does not put the value in profile settings or on the command line. The key is available to the whole container process.

Overrides: `HOME_PI_STANDALONE_DATA`, `HOME_PI_STANDALONE_PORT`, `HOME_PI_STANDALONE_NAME` and `HOME_PI_STANDALONE_IMAGE`. Use the same values for each command.

## HAOS development VM

Requires QEMU/KVM, OVMF, curl, xz, mtools, OpenSSH, tar, Node.js and grep.

```sh
dev/haos setup 18.4  # Prepare and start the VM
dev/haos sync        # Sync the app, integration, and Pi config
dev/haos sync-roam   # Deploy the separate home-pi-roam app for local HTTP
dev/haos logs
dev/haos ssh
dev/haos stop
dev/haos start
dev/haos status
dev/haos reset       # Delete working VM data without confirmation
```

Open http://127.0.0.1:18123/. New test accounts are `admin` / `admin` and `user` / `user`. The API token and SSH key are stored in `.local/haos/`.

Setup enables Home Assistant's Demo integration, assigns **Bed Light** to **Bedroom** and **Kitchen Lights** to **Kitchen**, and exposes both to Assist. These are dummy lights, so they change state without controlling hardware. The assignments are saved before freezing the prepared image and restored by reset for newly prepared VMs.

Rerunning `setup` on an already prepared VM starts the working VM if needed and reapplies the demo defaults there. It does not modify the frozen image. `sync` leaves the demo entities, areas, and Assist exposure alone. If the frozen image predates the Demo integration, you can still start the VM and run `sync`, but `setup` and `reset` require a new image. Stop the VM, move `.local/haos/` (or `HAOS_DIR`) aside to preserve its files, and run `setup` again.

`sync` rebuilds Home Pi only when its staged build inputs change. It refreshes the Supervisor app store on first install, when `apps/home-pi/config.yaml` changes, or when the previous app deployment did not complete. An ordinary source change does not refresh the store.

`sync` installs `ha-integration/custom_components/home_pi/` into Home Assistant's `/config/custom_components/` and restarts Core only when the integration files change or a previous integration deployment did not complete. See the [integration setup instructions](../ha-integration/README.md) to enable Assist tools.

Each `sync` still copies config into the app's `/data/agent/`. For an installed app, config is copied before rebuilding so the new instance starts with the latest files.

Defaults are 2 CPUs and 4096 MiB RAM. Overrides: `HAOS_CPUS`, `HAOS_MEMORY`, `HAOS_WEB_PORT`, `HAOS_SSH_PORT`, `HAOS_FIRMWARE`, `HAOS_DIR`, `HAOS_LOCAL_APPS_DIR` and `HAOS_APP_DATA_DIR`. Use the same values for each command.

### Clean VM for store and Marketplace installs

`dev/haos-clean` runs a second VM without Home Pi, so you can test installation the way a user does it. It needs the prepared image from `dev/haos setup`, but no setup of its own.

```sh
dev/haos-clean start   # Create the disk on first use and start the VM
dev/haos-clean stop    # Shut down and keep installed components
dev/haos-clean reset   # Delete clean VM data without confirmation
dev/haos-clean status
dev/haos-clean logs    # Follow the store-installed Home Pi app
dev/haos-clean ssh
```

Open http://localhost:18124/ and sign in as `admin` / `admin`. Use `localhost` here and `127.0.0.1` for the dev VM, because Ingress cookies are shared between ports on the same hostname.

1. Add `https://github.com/narkaTee/home-pi` as an app store repository and install Home Pi.
2. Install the integration through the Marketplace as described in its [README](../ha-integration/README.md).
3. Install Pi extensions in Home Pi under **Settings → Packages**.

This tests published versions, not your checkout. `sync` and `sync-roam` are refused, and Pi config is not copied. To test an update, keep the VM's disk and start it again after publishing the new version.

Both VMs can run at once. The clean VM stores its data in `.local/haos-clean/` and only reads the prepared image, SSH key and API token from `.local/haos/`. If you rebuild the prepared image, run `dev/haos-clean reset`.

Overrides: `HAOS_CLEAN_DIR`, `HAOS_CLEAN_WEB_PORT` and `HAOS_CLEAN_SSH_PORT`. `HAOS_DIR`, `HAOS_CPUS`, `HAOS_MEMORY` and `HAOS_FIRMWARE` also apply.

### Pi Roam in the HAOS development VM

Restart an already running VM once to pick up the Roam port forward, then run `dev/haos sync-roam`. It installs or rebuilds only `home-pi-roam`, sets its dev port and publishes the app port inside the guest. It stages the workspace plugin outside the workspace and leaves the original app and integration alone. It packs the protocol from your checkout into the temporary build context, so no protocol publish is needed.

Open the one-time owner link in the Home Pi Roam app's **Log** tab. After sign-in, use **Open Web UI** or visit `http://127.0.0.1:18799/` directly. QEMU forwards port `18799` on your machine's loopback interface to the same port in the guest. No Ingress, TLS proxy, or SSH tunnel is needed. Do not publish the app on LAN-facing HAOS installations.
