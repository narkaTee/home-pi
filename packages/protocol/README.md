# Home Pi Protocol

Schemas and validators for communication between Home Pi components.

`schemas/assist.schema.json` defines the common tool offer, call, and result payloads. `schemas/roam-assist.schema.json` defines the paired Roam Conversation frames. `schemas/session.schema.json` defines the original Home Pi `/api/sessions/ws` commands and server frames. It does not interpret Pi events or successful response payloads that only an individual client uses, apart from the stream and turn outcome guards used by the Home Assistant client.

Run these from the repository root:

```sh
npm run generate -w @home-pi/protocol
npm run check -w @home-pi/protocol
npm test -w @home-pi/protocol
```

The generator creates this package's TypeScript declarations and JavaScript validators, and bundles the same schemas as Python data for the HA integration. The original Home Pi server and web client import `@home-pi/protocol/session` from the workspace. The Roam plugin imports `@home-pi/protocol/roam-assist` from the workspace in development and from the pinned npmjs release in the HAOS image. Edit the canonical JSON fixtures under `test/`. The generator copies them into `ha-integration/tests/components/home_pi/fixtures/` so both runtimes test the same cases and the Python suite can run independently. The check command rejects missing or out of date copies.

Publish a new protocol release before using that release in a Roam app build. Keep its version, the profiles plugin package and manifest versions, and the plugin's exact protocol dependency aligned.

The schemas define wire shapes. The socket handlers still enforce frame byte limits, active call IDs, ordering, authorization, unique tool names, and which tools are offered for a turn. The original Home Pi server validates Assist offers separately to preserve its detailed error messages. Roam's internal worker contracts are not part of either WebSocket protocol.
