import { closeSync, readFileSync } from "node:fs";
import {
	closeOnSignals,
	createPiServices,
	createServer,
	DirectoryConfigStore,
	ServerEnvironment,
} from "@home-pi/pi-server";
import { createAccess } from "./access.js";
import { registerFrontend } from "./frontend.js";

let bridgeToken: string | undefined;
if (process.argv[2] === "--read-app-options") {
	// The root entrypoint opens Supervisor's options before dropping privileges.
	try {
		const options = JSON.parse(readFileSync(3, "utf8"));
		const token = options?.assist_bridge_token;
		if (typeof token === "string" && token.trim()) bridgeToken = token.trim();
	} catch {
		// Parse errors can contain part of the options file, including secrets.
		console.warn("Unable to read Home Assistant app options.");
	} finally {
		closeSync(3);
	}
}

const store = new DirectoryConfigStore("/data/agent", [
	{ id: "conversation", name: "Conversation" },
	{ id: "ai-task", name: "AI Task" },
]);

await store.init();
const environment = new ServerEnvironment(store.dir);
await environment.apply();

const services = createPiServices(store);
const access = createAccess(bridgeToken);
const app = await createServer({ store, environment, ...services, access });
await registerFrontend(app);

closeOnSignals(app);
await app.listen({
	port: 8099,
	host: "0.0.0.0",
});

console.log("home-pi started");
