# pi-server

`@home-pi/pi-server` manages profiles and packages over HTTP and runs Pi sessions over WebSocket. It owns session lifecycle and coordinates profile operations. [pi-runtime](../pi-runtime/README.md) creates and configures the native Pi sessions. The server does not mount frontend assets. The [standalone app](../../apps/pi-server/src/index.ts) shows how a caller can mount the built frontend on the returned Fastify instance.

## Configure profiles

A profile is a normal Pi agent directory paired with a workspace. You can manage native Pi files such as `settings.json`, `SYSTEM.md`, `extensions/`, and workspace `.pi/` configuration with an editor or configuration management tool. You don't need the server API or web UI to edit those files. The server manages the profile's ID and name in `profile.json`.

`store.init()` creates the `default` profile when the app does not supply a list. Pass an array of `{ id, name }` profiles as the second `DirectoryConfigStore` constructor argument to seed a different set. Existing profiles are not overwritten. Each profile gets a private workspace and its own session history:

```text
<data>/
  environment.json            # Server-wide environment variables, if configured
  shared/
    auth.json                 # Pi credentials, if using stored credentials
    models.json               # Optional custom providers and models
    settings.json             # Optional shared model defaults
  profiles/
    <id>/
      profile.json            # Server-managed profile ID and name
      settings.json           # Native Pi settings
      SYSTEM.md               # Optional profile prompt
      extensions/             # Optional profile extensions
      workspace/              # Pi's working directory
        .pi/                  # Optional project settings and extensions
      sessions/               # Pi's saved session history
      files/<sessionId>/      # Optional files owned by a session
```

Put Pi credentials in `shared/auth.json` or configure the provider's environment variable. For each model default, the server checks project settings first, then profile settings, then `shared/settings.json`. Only `defaultProvider` and `defaultModel` are read from shared settings. If none are configured, Pi selects a chat model automatically. See [pi-runtime configuration](../pi-runtime/README.md#configure-the-profiles) for examples.

The standalone server and Home Pi app provide **Settings > Server** for server-wide environment variables. Saved values are stored in `environment.json` with owner-only permissions and are not returned by the API. Changes immediately update the process environment and override inherited values and the Home Pi Brave add-on option. Deleting a variable restores its value from before the override, or removes it if there was none. The fallback is captured in memory for each process, including at startup. All profiles and extensions can access these variables and should not modify variables managed in settings. Extensions that cache values may not pick up changes immediately. Server configuration read at startup still requires a restart.

New profiles start with `"defaultTools": []` and no profile extensions. Pi can load project settings, extensions, and applicable `AGENTS.md` files from its workspace. Extensions run with the server's permissions. A separate workspace is not a sandbox. Configuration changes apply to new sessions.

## Start a server

```ts
import {
  closeOnSignals,
  createPiServices,
  createServer,
  DirectoryConfigStore,
  type AccessPolicy,
} from "@home-pi/pi-server";

const store = new DirectoryConfigStore("./pi-data");
await store.init();

// Allow all requests for trusted local development only.
const access: AccessPolicy = {
  allowRequest: () => true,
  authorize: () => true,
  authorizeWebSocket: () => true,
};

const app = await createServer({
  store,
  ...createPiServices(store),
  access,
  toolBridge: false,
});

closeOnSignals(app);
await app.listen({ host: "127.0.0.1", port: 8099 });
```

### Logging

By default, `createServer` creates an `info` logger that writes to the console. Pass `logger: createLogger("debug")` to change the level, or pass a custom `Logger` function that receives `(level, message)`. Import `createLogger` and the `Logger` type from `@home-pi/pi-server`.

Keep a reference to the logger returned by `createLogger()` to change its level at runtime. For example, `logger.updateLevel("debug")` enables debug output for subsequent messages without restarting or recreating the server. This does not persist the level.

The built-in logger writes plain text with a UTC timestamp and level, for example `2026-12-27T18:46:23.000Z [info] Ready.` The server does not log routine HTTP traffic. It logs safe summaries of unexpected HTTP failures and shutdown errors. The `debug` level also reports integration connection checks.

## API

### Tool Bridge settings

Pi-server loads the bridge credential through `ConfigStore.loadToolBridgeCredential`. `DirectoryConfigStore` owns the token file, generates the token if missing, and replaces it atomically on rotation. Custom stores can provide the same interface without exposing a file path. The token never bypasses ordinary request or WebSocket admission.

Define `access.allowToolBridge(req, { verifyToken })` to add checks or replace the token check for setup verification and new session sockets. Without the hook, pi-server calls `verifyToken()` itself. The hook's result is final: returning `false` never falls back to the bearer token. For example, return `isTrustedPeer(req) && verifyToken()` to require both checks.

The settings route `/api/setting/bridge-token` requires `tool-bridge:read` for availability (`GET`) and copying the token (`POST`), and `tool-bridge:write` for rotation (`PUT`). Rotating the token does not change authorization for already-open sockets.

Pass `toolBridge: "external"` when the access hook handles authentication without a local token. In that mode `verifyToken()` always returns `false`, the server does not load local credentials, and the settings route is not mounted. Pass `toolBridge: false` to disable the bridge entirely, without invoking the hook. The standalone app enables the bridge and generates a token by default. Its allow-all policy lets any client that can reach the server copy or rotate the token, so keep it on a trusted network.

### Profiles and settings

The server lists profiles at `GET /api/profiles`. Create a profile to get its generated ID:

```http
POST /api/profiles
Content-Type: application/json

{"name":"Kitchen"}
```

Use `/api/profiles/:id` to read, rename (`PUT`), or delete it (`DELETE`). The `default` profile cannot be deleted. Include `imageGenerationProfileId` in a `PUT` to enable the chat image tool with a separate image profile. Omit the field to leave it unchanged, or pass `null` to disable the tool. A missing target is not replaced automatically.

Settings writes replace the whole JSON document. Read the current settings first:

```http
GET /api/profiles/default/settings
```

Send the returned `ETag` as `If-Match` along with the updated document. Replace `"REVISION"` with the actual header value:

```http
PUT /api/profiles/default/settings
Content-Type: application/json
If-Match: "REVISION"

{"defaultTools":["read"]}
```

If the settings changed since the read, the server returns `412 Precondition Failed`. Reload before retrying. `/api/files/settings.json` is an alias for the first seeded profile's settings and uses the same revision. `/api/files/auth.json`, `/api/files/models.json`, and `/api/files/shared-settings.json` address the shared configuration files.

### Packages

`GET /api/profiles/:id/packages` lists configured packages from both profile and workspace settings. The server installs and removes packages only in the workspace's `.pi/settings.json`. Change the profile JSON directly to add or remove a profile declaration. `update` uses Pi's native matching across both scopes without changing the declarations.

```http
POST /api/profiles/default/packages/install
Content-Type: application/json

{"source":"npm:@narkatee/pi-web-tools"}
```

Use the source from the list for `POST .../update` and `POST .../remove`. Package commands return the updated list as `{ packages: [...] }` and do not require a profile settings revision. Server-local paths are disabled unless the host passes `localPackageRoot` to `createPiServices()`. Install only trusted packages and start a fresh session to load package changes.

### Profile capabilities

`GET /api/profiles/:id/capabilities` reports which operations Home Pi can run for the profile. It uses the project, profile, and shared model settings, then checks the configured model against Pi's catalog. A ready response includes `capabilities` with `chat`, `generateImage`, and `imageInput` flags, plus the provider and model ID when a model is configured. A profile with no model settings uses Pi's automatic chat selection. Chat snapshots report whether the active model accepts image input.

An explicitly configured model that is unavailable or matches both the chat and image catalogs is reported as `unavailable` or `ambiguous`. The server does not substitute a chat model for an image profile.

### Sessions over WebSocket

Home Assistant checks `GET /api/connection` before configuring a server. A compatible endpoint returns `204` and `X-Home-Pi-Session-Protocol: 1`. When sent an Authorization header, it checks Assist bridge access using the same policy as the session socket. An accepted token adds `X-Home-Pi-Assist-Bridge: verified`. A rejected token returns `403` without the verification header. The probe does not create a session or call the model.

Connect to `ws://127.0.0.1:8099/api/sessions/ws`. Send JSON commands with a request `id`. The server responds with `{ kind: "response", id, ok, result }` or `{ kind: "response", id, ok: false, error }`. Session events arrive separately with `kind: "event"`.

Send `watch` to list sessions for a profile and receive changes to the list. Send `create` to start a new session and get its ID:

```jsonl
{"id":"1","op":"watch","profileId":"default"}
{"id":"2","op":"create","profileId":"default"}
```

Use the returned session ID, or an existing ID from `watch`. Send `attach` first and wait for its response, which includes the saved messages. Then send a turn:

```jsonl
{"id":"3","op":"attach","profileId":"default","sessionId":"SESSION_ID"}
{"id":"4","op":"turn","profileId":"default","sessionId":"SESSION_ID","text":"What can you help me with?"}
```

An accepted `turn` response does not mean the model has finished. Read `session_event` frames for native Pi events and `turn_finished` for the outcome. Use `abort` to stop a turn, `detach` to stop receiving the session's events, or `delete` to remove its saved history.

A `turn` can include `images`, an array of `{ mimeType, data }` objects. `data` is standard base64 without a data URL prefix. Supported MIME types are `image/jpeg`, `image/png`, `image/gif`, and `image/webp`. Limits apply to the image count, combined decoded image size, and inbound WebSocket message size. If the active model does not accept images, the turn is rejected with `IMAGE_INPUT_UNSUPPORTED`. A turn cannot combine `images` and `assist`.

Use `generate_image` with a `profileId`, `text`, and optional `images` in the same format as a turn. Do not send a `sessionId` or `assist`. The command requires session creation and control access. It returns `{ sessionId, model, image }`, where `image` contains base64 `data` and `mimeType`. The selected profile must explicitly configure an image model. The command records a fresh session with `kind: "image-generation"` in its snapshot. These sessions can be opened or deleted, but chat turns are rejected.

An opted-in chat profile exposes the `home_pi_generate_image` tool. A refinement can reference one image from the same chat by its ID or `latest`. The chat tool returns only the generated image ID and model name. The pixels are saved under the owning chat session's `files/<sessionId>/` directory and can be retrieved with `GET /api/profiles/:profileId/sessions/:sessionId/images/:imageId` using session observation access. Deleting the chat deletes its images.

An authenticated turn bridge socket can attach to a session and include `systemPrompt` with `turn`. The value must be a nonblank string. It replaces the full application system prompt for that turn, including model calls after tool results, without changing the tool declarations. Omit it to use the normal prompt. Send it on every turn that needs it, including after reconnects. Pi session logs record changes to the override as `home-pi:system-prompt-override` custom entries (`null` when returning to the normal prompt).

An authenticated Assist bridge socket can attach to a session and include `assist: { prompt, tools }` with `turn`. The `assist.prompt` is appended only when `systemPrompt` is omitted. Each tool has a `name`, `description` and object `parameters` JSON schema. The caller supplies the final tool name, including any prefix, and it must be at most 64 characters. The tools apply to that turn only. `tool_call` frames go only to the bridge socket and carry `turnId` (the `turn` request ID), `callId`, `profileId`, `sessionId`, `name` and `arguments`. Reply on the same socket with a `tool_result` request containing those IDs and `result: { data, error }`. Late and duplicate replies are rejected. Invalid tool offers fail the whole turn with `INVALID_INPUT` and a human-readable `detail`. Only one Assist tool offer is allowed per socket.
