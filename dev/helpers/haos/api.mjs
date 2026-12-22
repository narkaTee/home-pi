export async function websocket(base, token, action) {
  const url = new URL("/api/websocket", base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(url);
  const pending = new Map();
  let id = 0;

  const auth = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("WebSocket authentication timed out")), 15000);
    const disconnect = () => {
      clearTimeout(timeout);
      reject(new Error("Home Assistant WebSocket disconnected"));
      for (const { finish } of pending.values()) finish(new Error("Home Assistant WebSocket disconnected"));
    };
    ws.onerror = disconnect;
    ws.onclose = disconnect;
    ws.onmessage = ({ data }) => {
      const msg = JSON.parse(String(data));
      if (msg.type === "auth_required") {
        ws.send(JSON.stringify({ type: "auth", access_token: token }));
      } else if (msg.type === "auth_ok") {
        clearTimeout(timeout);
        resolve();
      } else if (msg.type === "auth_invalid") {
        clearTimeout(timeout);
        reject(new Error("WebSocket authentication rejected"));
      } else if (msg.type === "result") {
        const request = pending.get(msg.id);
        if (request) request.finish(msg.success ? null : new Error(`${request.type}: ${JSON.stringify(msg.error)}`), msg.result);
      }
    };
  });

  try {
    await auth;
    return await action((type, args = {}) => new Promise((resolve, reject) => {
      if (ws.readyState !== WebSocket.OPEN) return reject(new Error("Home Assistant WebSocket is closed"));
      const next = ++id;
      const timer = setTimeout(() => finish(new Error(`${type} timed out`)), 15000);
      const finish = (error, result) => {
        clearTimeout(timer);
        pending.delete(next);
        if (error) reject(error);
        else resolve(result);
      };
      pending.set(next, { type, finish });
      try {
        ws.send(JSON.stringify({ id: next, type, ...args }));
      } catch (error) {
        finish(error);
      }
    }));
  } finally {
    ws.close();
  }
}
