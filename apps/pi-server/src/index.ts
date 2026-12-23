import { closeOnSignals } from "@home-pi/pi-server";
import { publicDir } from "@home-pi/pi-web";
import { createStandaloneServer } from "./server.js";

const app = await createStandaloneServer({
	dataDir:
		process.env.PI_SERVER_DATA_DIR || process.env.PI_AGENT_DIR || "/data",
	publicDir: process.env.PI_SERVER_PUBLIC_DIR || publicDir,
	localPackageRoot: process.env.PI_PACKAGE_LOCAL_ROOT,
});
closeOnSignals(app);
await app.listen({
	host: process.env.PI_SERVER_HOST || "0.0.0.0",
	port: Number(process.env.PORT || 8099),
});
console.log("pi-server started");
