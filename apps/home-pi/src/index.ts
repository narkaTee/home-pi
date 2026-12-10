import { readFile } from "node:fs/promises";
import {
	closeOnSignals,
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "@home-pi/pi-server";
import { publicDir } from "@home-pi/pi-web";
import { createAccess } from "./access.js";
import { createAdminVerifier } from "./admin.js";

const standalone = process.env.HOME_PI_STANDALONE === "1";
if (!standalone && !process.env.BRAVE_SEARCH_API_KEY) {
	try {
		const options = JSON.parse(await readFile("/data/options.json", "utf8"));
		const key = options?.brave_search_api_key;
		if (typeof key === "string" && key.trim())
			process.env.BRAVE_SEARCH_API_KEY = key.trim();
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
			// Parse errors can contain part of the options file, including secrets.
			console.warn("Unable to read Home Assistant add-on options.");
		}
	}
}
const store = new DirectoryConfigStore(
	process.env.HOME_PI_AGENT_DIR || (standalone ? "./data" : "/data/agent"),
);

await store.init();

const services = createPiServices(store, {
	sharedCwd: process.env.HOME_PI_CWD || undefined,
	localPackageRoot: process.env.PI_PACKAGE_LOCAL_ROOT,
});
const app = await createServer({
	store,
	...services,
	publicDir,
	access: createAccess(
		standalone,
		createAdminVerifier(process.env.SUPERVISOR_TOKEN),
		process.env.HOME_PI_WS_ORIGINS?.split(",")
			.map((origin) => origin.trim())
			.filter(Boolean),
	),
});

closeOnSignals(app);
await app.listen({
	port: Number(process.env.PORT || 8099),
	host: standalone ? "127.0.0.1" : "0.0.0.0",
});

console.log("home-pi started");
