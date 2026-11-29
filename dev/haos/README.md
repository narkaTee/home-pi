# HAOS development VM

Requires QEMU/KVM, OVMF, curl, xz, mtools, OpenSSH, tar, Node.js and grep. Run from the repository root:

```sh
dev/haos/haos setup 18.4  # Prepare and start the VM
dev/haos/haos sync        # Rebuild or install and start the app
dev/haos/haos logs
dev/haos/haos ssh
dev/haos/haos stop
dev/haos/haos start
dev/haos/haos status
dev/haos/haos reset       # Delete working VM data without confirmation
```

Open http://127.0.0.1:18123/. New test accounts are `admin` / `admin` and `user` / `user`. The API token and SSH key are stored in `.local/haos/`.

Each `sync` copies the available [shared configuration](../../DEVELOPMENT.md#shared-credentials-and-settings) into the app's `/data/agent/shared/`, overwriting matching files. Missing source files leave existing copies unchanged. OAuth refreshes may rotate tokens, so use separate test credentials.

Defaults are 2 CPUs and 4096 MiB RAM. Overrides: `HAOS_CPUS`, `HAOS_MEMORY`, `HAOS_WEB_PORT`, `HAOS_SSH_PORT`, `HAOS_FIRMWARE`, `HAOS_DIR`, `HAOS_LOCAL_APPS_DIR`, `HAOS_APP_DATA_DIR` and `HOME_PI_PI_CONFIG`. Use the same values for each command.

SSH host-key verification is disabled. Do not expose the VM's forwarded ports.
