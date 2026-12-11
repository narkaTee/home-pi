# @home-pi/pi-server

Provides profile and session management and an API for clients. It owns server-level lifecycle and delegates Pi session creation and operation to `pi-runtime`. Its storage, access-control and transport boundaries are independent of Home Assistant.

`createPiServices` wires up the session, profile, and package services. `ProfileActivity` coordinates operations across them without owning session or configuration state. HTTP and WebSocket routes receive only the services they use. Route registration lives in `src/routes-*.ts`; `src/index.ts` assembles the server.

Keep unit tests in `test/<source-name>.test.ts`, for example `test/profile-activity.test.ts` for `src/profile-activity.ts`. Name integration tests for the boundary they exercise, for example `test/profile-packages-api.test.ts`.
