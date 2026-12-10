import assert from "node:assert/strict";
import { test } from "node:test";
import Fastify from "fastify";
import { closeOnSignals } from "../src/shutdown.js";

test("termination signals close the server once and remove their handlers", {
	timeout: 5000,
}, async () => {
	const app = Fastify();
	const beforeTerm = process.listeners("SIGTERM");
	const beforeInt = process.listeners("SIGINT");
	const closing = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	let calls = 0;
	const close = app.close.bind(app);
	app.close = (() => {
		calls++;
		return close();
	}) as typeof app.close;
	app.addHook("onClose", async () => {
		closing.resolve();
		await release.promise;
	});
	closeOnSignals(app);
	try {
		const terminate = process
			.listeners("SIGTERM")
			.find((handler) => !beforeTerm.includes(handler));
		const interrupt = process
			.listeners("SIGINT")
			.find((handler) => !beforeInt.includes(handler));
		assert.ok(terminate && interrupt);
		terminate("SIGTERM");
		interrupt("SIGINT");
		await closing.promise;
		assert.equal(calls, 1);
	} finally {
		release.resolve();
		await close();
	}
	assert.deepEqual(process.listeners("SIGTERM"), beforeTerm);
	assert.deepEqual(process.listeners("SIGINT"), beforeInt);
});
