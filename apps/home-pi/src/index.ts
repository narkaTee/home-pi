import { closeSync, readFileSync } from "node:fs";
import {
	closeOnSignals,
	createLogger,
	createPiServices,
	createServer,
	DirectoryConfigStore,
	ServerEnvironment,
} from "@home-pi/pi-server";
import { createAccess } from "./access.js";
import { registerFrontend } from "./frontend.js";
import { readLogOptions } from "./options.js";

declare const __HOME_PI_VERSION__: string;
const version =
	typeof __HOME_PI_VERSION__ === "undefined"
		? "development"
		: __HOME_PI_VERSION__;

const logOptions = (() => {
	if (!process.argv.includes("--read-app-options")) return readLogOptions();
	try {
		return readLogOptions(() => readFileSync(3, "utf8"));
	} finally {
		closeSync(3);
	}
})();
const log = createLogger(logOptions.level);
if (logOptions.invalid)
	log("warning", "Could not read the app log level. Using info.");
if (process.argv.includes("--migrated-data"))
	log("info", "Migrated ownership of existing Home Pi data.");

const store = new DirectoryConfigStore("/data/agent", [
	{ id: "conversation", name: "Conversation" },
	{ id: "ai-task", name: "AI Task" },
]);

let failure = "Cannot initialize /data/agent. Check the app data permissions.";
let app: Awaited<ReturnType<typeof createServer>> | undefined;
try {
	await store.init();

	failure =
		"Cannot load the server environment. Check the Environment settings.";
	const environment = new ServerEnvironment(store.dir);
	await environment.apply();

	failure =
		"Cannot configure the Home Pi server. Check the app data and settings.";
	const services = createPiServices(store);
	const access = createAccess();
	app = await createServer({
		store,
		environment,
		...services,
		access,
		logger: log,
	});
	await registerFrontend(app);

	failure = "Cannot start Home Pi on port 8099. Check the app's Ingress setup.";
	closeOnSignals(app);
	await app.listen({ port: 8099, host: "0.0.0.0" });
	log("info", `Home Pi ${version} started on port 8099.`);
} catch {
	log("error", failure);
	process.exitCode = 1;
	await app?.close().catch(() => {
		log("error", "Could not close the Home Pi server after startup failed.");
	});
}
