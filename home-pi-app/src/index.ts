import { createAdminVerifier } from "./admin.js";
import { ConfigStore } from "./config-store.js";
import { PiRuntime } from "./pi-runtime.js";
import { createServer } from "./server.js";

const standalone = process.env.HOME_PI_STANDALONE === "1";
const store = new ConfigStore(
	process.env.HOME_PI_AGENT_DIR || (standalone ? "./data" : "/data/agent"),
);

await store.init();

const app = await createServer({
	standalone,
	store,
	runtime: new PiRuntime(store),
	publicDir: "./public",
	isAdmin: createAdminVerifier(process.env.SUPERVISOR_TOKEN),
});

await app.listen({
	port: Number(process.env.PORT || 8099),
	host: standalone ? "127.0.0.1" : "0.0.0.0",
});

console.log("home-pi started");
