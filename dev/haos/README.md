# HAOS development VM

Requires QEMU/KVM, OVMF, curl, xz, mtools, OpenSSH, tar, Node.js and grep.

From the repository root:

```sh
dev/haos/haos setup 18.4  # Prepare HAOS and start the working VM
dev/haos/haos sync        # Sync, install or rebuild, and start the app
dev/haos/haos logs        # Follow app logs
dev/haos/haos ssh         # Open a root SSH session
dev/haos/haos stop
dev/haos/haos start
dev/haos/haos status
dev/haos/haos reset       # Delete all working VM data without confirmation
```

Open http://127.0.0.1:18123/. New test accounts: `admin` / `admin` and `user` / `user`. Existing prepared images retain their original accounts. The API token and SSH key are stored in `.local/haos/`.

Defaults are 2 CPUs and 4096 MiB RAM. Override with `HAOS_CPUS`, `HAOS_MEMORY`, `HAOS_WEB_PORT`, `HAOS_SSH_PORT`, `HAOS_FIRMWARE` or `HAOS_DIR`. Use the same settings for each command.

SSH host-key verification is disabled for the local VM. Do not expose its forwarded ports or use production credentials.
