import { resolve } from "node:path";
import staticFiles from "@fastify/static";
import {
	closeOnSignals,
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "@home-pi/pi-server";
import { publicDir } from "@home-pi/pi-web";

const dataDir =
	process.env.PI_SERVER_DATA_DIR || process.env.PI_AGENT_DIR || "/data";
const store = new DirectoryConfigStore(dataDir);
await store.init();
const services = createPiServices(store, {
	localPackageRoot: process.env.PI_PACKAGE_LOCAL_ROOT,
});
const app = await createServer({
	store,
	...services,
	access: {
		allowRequest: () => true,
		authorize: () => true,
		authorizeWebSocket: () => true,
	},
});
await app.register(staticFiles, {
	root: resolve(process.env.PI_SERVER_PUBLIC_DIR || publicDir),
});
closeOnSignals(app);
await app.listen({
	host: process.env.PI_SERVER_HOST || "0.0.0.0",
	port: Number(process.env.PORT || 8099),
});
console.log("pi-server started");
