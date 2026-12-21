import staticFiles from "@fastify/static";
import type { createServer } from "@home-pi/pi-server";
import { publicDir } from "@home-pi/pi-web";

export async function registerFrontend(
	app: Awaited<ReturnType<typeof createServer>>,
	root = publicDir,
) {
	await app.register(staticFiles, { root });
}
