# Standalone pi-server

From the repository root:

```sh
podman build -f apps/pi-server/Dockerfile -t pi-server .
mkdir -p pi-data
podman run --rm -p 127.0.0.1:8099:8099 -v "$PWD/pi-data:/data:Z" pi-server
```

Open http://127.0.0.1:8099/. The standalone server uses an allow-all access policy. Do not expose it to untrusted clients.

## Configuration

The data directory defaults to `/data`. Override it with `PI_SERVER_DATA_DIR` or use `PI_AGENT_DIR` as a fallback. The server seeds a profile with the ID `default`.

See [Pi Server profile configuration](../../packages/pi-server/README.md#configure-profiles) for the shared directory layout and settings precedence. In the web interface, use **Shared provider configuration** to set the model defaults.
