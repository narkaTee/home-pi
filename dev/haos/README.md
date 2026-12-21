# HAOS development VM

Requires QEMU/KVM, OVMF, curl, xz, mtools, OpenSSH, tar, Node.js and grep. Run from the repository root:

```sh
dev/haos/haos setup 18.4  # Prepare and start the VM
dev/haos/haos sync        # Sync the app, integration, and demo fixtures
dev/haos/haos logs
dev/haos/haos ssh
dev/haos/haos stop
dev/haos/haos start
dev/haos/haos status
dev/haos/haos reset       # Delete working VM data without confirmation
```

Open http://127.0.0.1:18123/. New test accounts are `admin` / `admin` and `user` / `user`. The API token and SSH key are stored in `.local/haos/`.

Setup enables Home Assistant's Demo integration, assigns **Bed Light** to **Bedroom** and **Kitchen Lights** to **Kitchen**, and exposes both to Assist. These are dummy lights, so they change state without controlling hardware. The assignments are saved before freezing the prepared image and restored by reset for newly prepared VMs.

`sync` reapplies the two managed assignments and exposures on the running VM, including VMs prepared before the assignments were added. It does not update the frozen disk. If the disk predates the Demo integration entirely, you can still start it and run `sync`, but recreating it is required to use `setup` and `reset`. Stop it, move `.local/haos/` (or `HAOS_DIR`) aside to preserve its files, and run `setup` again.

Each `sync` stages the app and installs `custom_components/home_pi/` into Home Assistant's `/config/custom_components/`. It restarts Core so **Home Pi** appears under **Settings → Devices & services → Add integration**. See the [integration setup instructions](../../custom_components/home_pi/README.md) to enable Assist tools.

Each `sync` also copies the available [shared configuration](../../DEVELOPMENT.md#shared-credentials-and-settings) into the app's `/data/agent/shared/`, overwriting matching files. Missing source files leave existing copies unchanged. OAuth refreshes may rotate tokens, so use separate test credentials.

Defaults are 2 CPUs and 4096 MiB RAM. Overrides: `HAOS_CPUS`, `HAOS_MEMORY`, `HAOS_WEB_PORT`, `HAOS_SSH_PORT`, `HAOS_FIRMWARE`, `HAOS_DIR`, `HAOS_LOCAL_APPS_DIR`, `HAOS_APP_DATA_DIR` and `HOME_PI_PI_CONFIG`. Use the same values for each command.

SSH host-key verification is disabled. Do not expose the VM's forwarded ports.
