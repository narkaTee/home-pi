import { resolve } from "node:path";
import staticFiles from "@fastify/static";
import {
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "@home-pi/pi-server";

export async function createStandaloneServer({
	dataDir,
	publicDir,
	localPackageRoot,
}: {
	dataDir: string;
	publicDir: string;
	localPackageRoot?: string;
}) {
	const store = new DirectoryConfigStore(dataDir);
	await store.init();
	const app = await createServer({
		store,
		...createPiServices(store, { localPackageRoot }),
		access: {
			allowRequest: () => true,
			authorize: () => true,
			authorizeWebSocket: () => true,
		},
	});
	await app.register(staticFiles, { root: resolve(publicDir) });
	return app;
}
