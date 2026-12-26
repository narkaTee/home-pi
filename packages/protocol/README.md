# Home Pi Protocol

Schemas and validators for communication between Home Pi components.

`schemas/assist.schema.json` defines the common tool offer, call, and result payloads. `schemas/roam-assist.schema.json` defines the frames for the paired Roam Conversation socket. The legacy `pi-server` socket still uses its own envelopes and is unchanged.

Run these from the repository root:

```sh
npm run generate -w @home-pi/protocol
npm run check -w @home-pi/protocol
npm test -w @home-pi/protocol
```

The generator creates this package's TypeScript declarations and JavaScript validators. The Roam plugin imports `@home-pi/protocol/roam-assist` from the workspace in development and from the pinned npmjs release in the HAOS image. The generator also bundles the same schema as Python data for the HA integration. Both runtimes validate locally. The test cases in `test/fixtures.json` run against both validators.

Publish the protocol before building an app that depends on that version. Keep its version, the profiles plugin package and manifest versions, and the plugin's exact protocol dependency aligned.

The schemas define wire shapes. The socket handlers still enforce frame byte limits, active call IDs, ordering, authorization, unique tool names, and which tools are offered for a turn. Roam's internal worker contracts are not part of either WebSocket protocol.
