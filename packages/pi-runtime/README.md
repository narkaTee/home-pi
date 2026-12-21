# pi-runtime

`@home-pi/pi-runtime` starts Pi SDK sessions from a profile directory, a workspace, and shared model configuration. `createSession()` returns Pi's `AgentSession` directly. Use the Pi SDK to prompt, subscribe to events, or inspect the session.

## Start a session

```ts
import { resolve } from "node:path";
import { createSession, disposeSession, type Profile } from "@home-pi/pi-runtime";

const data = resolve("./pi-data");
const profiles = {
  assistant: {
    profileDir: resolve(data, "profiles/assistant"),
    cwd: resolve(data, "workspaces/assistant"),
    sharedDir: resolve(data, "shared"),
  },
  project: {
    profileDir: resolve(data, "profiles/project"),
    cwd: resolve(data, "workspaces/project"),
    sharedDir: resolve(data, "shared"),
  },
} satisfies Record<string, Profile>;

const session = await createSession(profiles["assistant"]);
try {
  await session.prompt("What can you help me with?");
  console.log(session.getLastAssistantText());
  console.log(`Session ID: ${session.sessionId}`);
} finally {
  await disposeSession(session);
}
```

Each call starts a separate conversation. A `Profile` contains `profileDir`, `cwd`, and `sharedDir`. Pass the same profile to create or list sessions and manage packages. The caller chooses the directories and can name profiles however it likes. The runtime does not register profiles or read Home Pi's `profile.json`.

## Configure the profiles

```text
pi-data/
  shared/
    auth.json                 # Pi credentials, if using stored credentials
    models.json               # Optional custom providers and models
    settings.json             # Optional shared model defaults
  profiles/
    assistant/
      settings.json
    project/
      settings.json
  workspaces/
    assistant/
    project/
```

Use a provider and model you have access to. For example, put the following in `pi-data/shared/settings.json` and use the corresponding Pi credentials or provider environment variable:

```json
{
  "defaultProvider": "openai",
  "defaultModel": "gpt-5.4"
}
```

Only `defaultProvider` and `defaultModel` are read from shared settings. They fill in fields not set by the profile or project. Both example profiles use the same credentials and model defaults, but have different native Pi settings.

`pi-data/profiles/assistant/settings.json` disables Pi's built-in tools:

```json
{
  "defaultTools": []
}
```

`pi-data/profiles/project/settings.json` enables only Pi's read tool:

```json
{
  "defaultTools": ["read"]
}
```

`profileDir` is Pi's agent directory for the session. Put profile resources such as `SYSTEM.md` or `extensions/` there. `cwd` is the project directory for tool paths and resource discovery. Pi can read `AGENTS.md` from the workspace and its parents. Workspace `.pi/settings.json` can override profile settings. Start a new session to pick up configuration changes.

The runtime treats the workspace as trusted. Use only workspaces and extensions you trust. Extensions run with the host process's privileges. Separate profile directories are not a sandbox.

## List and reopen sessions

Pi stores conversation history under `<profileDir>/sessions/`. List saved sessions without loading them, then pass a Pi session ID to reopen one:

```ts
import { createSession, disposeSession, listSessions, type Profile } from "@home-pi/pi-runtime";

async function resumeProfile(profile: Profile, sessionId: string) {
  const saved = await listSessions(profile);
  if (!saved.some((session) => session.id === sessionId)) {
    throw new Error(`No saved session: ${sessionId}`);
  }

  const session = await createSession(profile, { sessionId });
  try {
    await session.prompt("Continue where we left off.");
    console.log(session.getLastAssistantText());
  } finally {
    await disposeSession(session);
  }
}
```

Pass the same profile configuration used to create the session. `disposeSession()` runs Pi's extension shutdown hook before disposing the SDK session.

## Manage packages

Pass the same profile to `profilePackageManager()` that you would pass to `createSession()`. You can manage packages without starting a session.

```ts
import { profilePackageManager } from "@home-pi/pi-runtime";

const packages = profilePackageManager(profiles.project);
const source = "npm:@narkatee/pi-web-tools";

await packages.change("install", source, "profile");
console.table(packages.list());

// Later, update or remove the package:
await packages.change("update", source, "profile");
await packages.change("remove", source, "profile");
```

`list()` returns configured packages from both scopes, with their `source`, `scope`, `installed`, and `filtered` status. Use the `source` reported by `list()` when updating or removing an entry.

- `"profile"` adds or removes the package entry in `<profileDir>/settings.json`.
- `"workspace"` adds or removes the entry in `<cwd>/.pi/settings.json`. Any profile using that workspace can load those packages.
- Updates follow Pi's package matching rules across both scopes. Local packages are loaded in place and are not updated by this utility.

To install a local package, pass a directory that is allowed to contain local packages as the second argument. The package path must already exist inside that directory. Without it, local installs are disabled.

```ts
import { resolve } from "node:path";
import { profilePackageManager } from "@home-pi/pi-runtime";

const localRoot = resolve("./local-packages");
const packages = profilePackageManager(profiles.project, localRoot);

await packages.change("install", resolve(localRoot, "my-tools"), "workspace");
console.table(packages.list());
```

Start a new session to load package changes. Install only packages you trust.
