// Run from a clean project with only the packed packages installed.
import assert from "node:assert/strict";
import staticFiles from "@fastify/static";
import { createSession } from "@home-pi/pi-runtime";
import {
	createPiServices,
	createServer,
	DirectoryConfigStore,
} from "@home-pi/pi-server";
import "@home-pi/protocol/assist";
import "@home-pi/protocol/roam-assist";
import "@home-pi/protocol/session";
import { publicDir } from "@home-pi/pi-web";

assert.equal(typeof createSession, "function");
const store = new DirectoryConfigStore("./pi-data");
await store.init();
const app = await createServer({
	store,
	...createPiServices(store),
	// Fastify injection never opens a listen socket.
	access: { allowRequest: () => true, authorize: () => true },
	toolBridge: false,
});
try {
	await app.register(staticFiles, { root: publicDir });
	const index = await app.inject("/");
	assert.equal(index.statusCode, 200);
	const script = index.body.match(
		/<script[^>]*\bsrc="\.\/(assets\/[^" ]+)"/,
	)?.[1];
	assert.ok(script, "Bundled HTML should reference a JS asset");
	assert.equal((await app.inject(`/${script}`)).statusCode, 200);
	assert.equal((await app.inject("/api/connection")).statusCode, 204);
	assert.equal((await app.inject("/api/profiles")).statusCode, 200);
} finally {
	await app.close();
}
