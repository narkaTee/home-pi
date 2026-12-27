import assert from "node:assert/strict";
import { vi } from "vitest";
import {
	CONNECTION_PATH,
	createLogger,
	createPiServices,
	createServer,
	type LogLevel,
} from "../src/index.js";
import { test } from "./fixtures.js";

const levels: LogLevel[] = ["debug", "info", "warning", "error"];
const access = {
	allowRequest: () => true,
	authorize: () => true,
};

const timestampPrefix = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z /;

function withoutTimestamp(line: string) {
	assert.match(line, timestampPrefix);
	return line.replace(timestampPrefix, "");
}

test("each log level includes messages at or above its threshold", () => {
	for (const [index, minimum] of levels.entries()) {
		const messages: string[] = [];
		const log = createLogger(minimum, (_, message) => messages.push(message));
		for (const level of levels) log(level, "test message");
		assert.deepEqual(
			messages.map(withoutTimestamp),
			levels.slice(index).map((level) => `[${level}] test message`),
		);
	}
});

test("plain text logs include the current UTC time and level", () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	try {
		vi.setSystemTime(new Date("2026-12-27T18:46:23.000Z"));
		const messages: string[] = [];
		const log = createLogger("info", (_, message) => messages.push(message));
		log("info", "Ready.");
		vi.setSystemTime(new Date("2026-12-27T18:46:24.123Z"));
		log("error", "Shutdown failed.");
		assert.deepEqual(messages, [
			"2026-12-27T18:46:23.000Z [info] Ready.",
			"2026-12-27T18:46:24.123Z [error] Shutdown failed.",
		]);
	} finally {
		vi.useRealTimers();
	}
});

test("the server's default logger suppresses debug and reports 5xx responses", async ({
	store,
}) => {
	const stdout = vi.spyOn(console, "log").mockImplementation(() => {});
	const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		const app = await createServer({
			store,
			access,
			...createPiServices(store),
		});
		app.get("/failed", (_, reply) => reply.code(503).send());
		try {
			assert.equal((await app.inject(CONNECTION_PATH)).statusCode, 204);
			assert.equal((await app.inject("/failed")).statusCode, 503);
			assert.equal(stdout.mock.calls.length, 0);
			assert.equal(stderr.mock.calls.length, 1);
			assert.ok(
				String(stderr.mock.calls[0]?.[0]).endsWith(
					"GET /failed returned HTTP 503.",
				),
			);
		} finally {
			await app.close();
		}
	} finally {
		stdout.mockRestore();
		stderr.mockRestore();
	}
});

test("updating the level affects subsequent logs without recreating the server", async ({
	store,
}) => {
	const messages: string[] = [];
	const logger = createLogger("info", (_, message) => messages.push(message));
	const app = await createServer({
		store,
		access,
		...createPiServices(store),
		logger,
	});
	try {
		assert.equal((await app.inject(CONNECTION_PATH)).statusCode, 204);
		assert.deepEqual(messages, []);

		logger.updateLevel("debug");
		assert.equal((await app.inject(CONNECTION_PATH)).statusCode, 204);
		assert.deepEqual(messages.map(withoutTimestamp), [
			"[debug] Integration connection check returned HTTP 204.",
		]);

		logger.updateLevel("warning");
		assert.equal((await app.inject(CONNECTION_PATH)).statusCode, 204);
		assert.equal(messages.length, 1);
	} finally {
		await app.close();
	}
});

test("HTTP logs omit request and error details, even at debug", async ({
	store,
}) => {
	const messages: string[] = [];
	const app = await createServer({
		store,
		access,
		...createPiServices(store),
		logger: createLogger("debug", (_, message) => messages.push(message)),
	});
	app.get("/private", (_, reply) => reply.code(403).send());
	app.post("/operations/:id", () => {
		throw new Error("dummy-secret");
	});
	try {
		assert.equal(
			(await app.inject("/private?query=dummy-secret")).statusCode,
			403,
		);
		assert.equal((await app.inject(CONNECTION_PATH)).statusCode, 204);
		const response = await app.inject({
			method: "POST",
			url: "/operations/dummy-secret?query=dummy-secret",
			headers: {
				authorization: "Bearer dummy-secret",
				"request-id": "dummy-secret",
			},
			payload: { secret: "dummy-secret" },
		});
		assert.equal(response.statusCode, 500);
		assert.equal(messages.length, 2);
		assert.equal(
			withoutTimestamp(messages[0] ?? ""),
			"[debug] Integration connection check returned HTTP 204.",
		);
		assert.match(
			withoutTimestamp(messages[1] ?? ""),
			/^\[error\] Request req-[a-z0-9]+: POST \/operations\/:id returned HTTP 500\.$/,
		);
	} finally {
		await app.close();
	}
});
