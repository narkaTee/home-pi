#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const port = process.env.HAOS_WEB_PORT || "18123";
const base = `http://127.0.0.1:${port}`;
const clientId = `${base}/`;
const dir = resolve(process.env.HAOS_DIR || ".local/haos");
const owner = {
  name: "Home Pi Admin",
  username: "admin",
  password: "admin",
  client_id: clientId,
  language: "en",
};
const user = { name: "Home Pi User", username: "user", password: "user" };

async function request(path, { data, token, form } = {}) {
  const response = await fetch(base + path, {
    method: data === undefined && form === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(form
        ? { "Content-Type": "application/x-www-form-urlencoded" }
        : data !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
    },
    body: form
      ? new URLSearchParams(form)
      : data !== undefined
        ? JSON.stringify(data)
        : undefined,
    signal: AbortSignal.timeout(30000),
  });
  const body = await response.text();

  if (!response.ok)
    throw new Error(`${path}: HTTP ${response.status}: ${body}`);
  return body ? JSON.parse(body) : {};
}

async function websocket(token, action) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/websocket`);
  const pending = new Map();
  let id = 0;

  const auth = new Promise((resolveAuth, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("WebSocket authentication timed out")),
      15000,
    );
    ws.onerror = () => {
      clearTimeout(timeout);
      reject(new Error("WebSocket connection failed"));
    };
    ws.onclose = () => {
      clearTimeout(timeout);
      reject(new Error("WebSocket closed"));
      for (const p of pending.values()) p.reject(new Error("WebSocket closed"));
    };
    ws.onmessage = (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.type === "auth_required")
        ws.send(JSON.stringify({ type: "auth", access_token: token }));
      else if (msg.type === "auth_ok") {
        clearTimeout(timeout);
        resolveAuth();
      } else if (msg.type === "auth_invalid") {
        clearTimeout(timeout);
        reject(new Error("WebSocket authentication rejected"));
      } else if (msg.type === "result" && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        msg.success
          ? p.resolve(msg.result)
          : p.reject(new Error(JSON.stringify(msg.error)));
      }
    };
  });

  try {
    await auth;
    const call = (type, args = {}) =>
      new Promise((resolveCall, reject) => {
        const next = ++id;
        pending.set(next, { resolve: resolveCall, reject });
        ws.send(JSON.stringify({ id: next, type, ...args }));
        setTimeout(() => {
          if (pending.delete(next)) reject(new Error(`${type} timed out`));
        }, 15000).unref();
      });
    return await action(call);
  } finally {
    ws.close();
  }
}

try {
  const state = await request("/api/onboarding");
  if (!Array.isArray(state) || state.some((step) => step.done))
    throw new Error(
      "Onboarding has already started. Refusing to change a partially configured instance.",
    );

  console.log("Creating test owner...");
  const { auth_code } = await request("/api/onboarding/users", { data: owner });
  const { access_token } = await request("/auth/token", {
    form: {
      grant_type: "authorization_code",
      client_id: clientId,
      code: auth_code,
    },
  });
  await request("/api/onboarding/core_config", {
    data: {},
    token: access_token,
  });
  await request("/api/onboarding/analytics", { data: {}, token: access_token });
  await request("/api/onboarding/integration", {
    data: { client_id: clientId, redirect_uri: clientId },
    token: access_token,
  });

  console.log("Creating regular test user...");
  const longLivedToken = await websocket(access_token, async (call) => {
    const created = await call("config/auth/create", {
      name: user.name,
      group_ids: ["system-users"],
    });
    await call("config/auth_provider/homeassistant/create", {
      user_id: created.user.id,
      username: user.username,
      password: user.password,
    });
    return await call("auth/long_lived_access_token", {
      client_name: "home-pi development",
      lifespan: 3650,
    });
  });

  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(resolve(dir, "api-token"), `${longLivedToken}\n`, {
    mode: 0o600,
    flag: "wx",
  });
  console.log(
    `Onboarding complete. Admin: ${owner.username} / ${owner.password}. User: ${user.username} / ${user.password}. Token saved to ${dir}/api-token.`,
  );
} catch (error) {
  console.error(
    `Onboarding failed: ${error.message}. The VM may be partially configured; inspect it before retrying.`,
  );
  process.exitCode = 1;
}
