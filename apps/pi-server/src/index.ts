import {
	createServer,
	DirectoryConfigStore,
	PiService,
} from "@home-pi/pi-server";
import { publicDir } from "@home-pi/pi-web";

const agentDir = process.env.PI_AGENT_DIR || "/data";
const store = new DirectoryConfigStore(agentDir);
await store.init();
const app = await createServer({
	store,
	runtime: new PiService(store, { agentDir, cwd: process.cwd() }),
	publicDir,
	access: { allowRequest: () => true, authorize: () => true },
});
await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT || 8099) });
console.log("pi-server started");
