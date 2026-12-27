import { readFile } from "node:fs/promises";
import {
	closeOnSignals,
	createPiServices,
	createServer,
	DirectoryConfigStore,
	ServerEnvironment,
} from "@home-pi/pi-server";
import { createAccess } from "./access.js";
import { registerFrontend } from "./frontend.js";

const standalone = process.env.HOME_PI_STANDALONE === "1";
let bridgeToken: string | undefined;
if (!standalone) {
	try {
		const options = JSON.parse(await readFile("/data/options.json", "utf8"));
		const key = options?.brave_search_api_key;
		if (
			!process.env.BRAVE_SEARCH_API_KEY &&
			typeof key === "string" &&
			key.trim()
		)
			process.env.BRAVE_SEARCH_API_KEY = key.trim();
		const token = options?.assist_bridge_token;
		if (typeof token === "string" && token.trim()) bridgeToken = token.trim();
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
			// Parse errors can contain part of the options file, including secrets.
			console.warn("Unable to read Home Assistant add-on options.");
		}
	}
}
const store = new DirectoryConfigStore(
	process.env.HOME_PI_AGENT_DIR || (standalone ? "./data" : "/data/agent"),
	[
		{ id: "conversation", name: "Conversation" },
		{ id: "ai-task", name: "AI Task" },
	],
);

await store.init();
const environment = new ServerEnvironment(store.dir);
await environment.apply();

const services = createPiServices(store, {
	localPackageRoot: process.env.PI_PACKAGE_LOCAL_ROOT,
});
const app = await createServer({
	store,
	environment,
	...services,
	access: createAccess(
		standalone,
		process.env.HOME_PI_WS_ORIGINS?.split(",")
			.map((origin) => origin.trim())
			.filter(Boolean),
		bridgeToken,
	),
});
await registerFrontend(app);

closeOnSignals(app);
await app.listen({
	port: Number(process.env.PORT || 8099),
	host: standalone ? "127.0.0.1" : "0.0.0.0",
});

console.log("home-pi started");
