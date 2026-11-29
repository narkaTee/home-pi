# Standalone pi-server

From the repository root:

```sh
podman build -f apps/pi-server/Dockerfile -t pi-server .
mkdir -p pi-data
podman run --rm -p 127.0.0.1:8099:8099 -v "$PWD/pi-data:/data:Z" pi-server
```

Open http://127.0.0.1:8099/. The mounted directory contains Pi configuration and credentials. The standalone server uses an allow-all access policy.
