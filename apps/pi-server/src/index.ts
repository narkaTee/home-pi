import {
	closeOnSignals,
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "@home-pi/pi-server";
import { publicDir } from "@home-pi/pi-web";

const dataDir =
	process.env.PI_SERVER_DATA_DIR || process.env.PI_AGENT_DIR || "/data";
const cwd = process.env.PI_SERVER_CWD || undefined;
const store = new DirectoryConfigStore(dataDir);
await store.init();
const services = createPiServices(store, {
	sharedCwd: cwd,
	localPackageRoot: process.env.PI_PACKAGE_LOCAL_ROOT,
});
const app = await createServer({
	store,
	...services,
	publicDir: process.env.PI_SERVER_PUBLIC_DIR || publicDir,
	access: {
		allowRequest: () => true,
		authorize: () => true,
		authorizeWebSocket: () => true,
	},
});
closeOnSignals(app);
await app.listen({
	host: process.env.PI_SERVER_HOST || "0.0.0.0",
	port: Number(process.env.PORT || 8099),
});
console.log("pi-server started");
