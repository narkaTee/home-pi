import {
	closeOnSignals,
	createPiServices,
	createServer,
	DirectoryConfigStore,
	ServerEnvironment,
} from "@home-pi/pi-server";
import { createAccess } from "./access.js";
import { registerFrontend } from "./frontend.js";

const store = new DirectoryConfigStore("/data/agent", [
	{ id: "conversation", name: "Conversation" },
	{ id: "ai-task", name: "AI Task" },
]);

await store.init();
const environment = new ServerEnvironment(store.dir);
await environment.apply();

const services = createPiServices(store);
const access = createAccess();
const app = await createServer({
	store,
	environment,
	...services,
	access,
});
await registerFrontend(app);

closeOnSignals(app);
await app.listen({
	port: 8099,
	host: "0.0.0.0",
});

console.log("home-pi started");
