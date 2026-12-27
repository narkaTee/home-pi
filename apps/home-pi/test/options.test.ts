import assert from "node:assert/strict";
import type { LogLevel } from "@home-pi/pi-server";
import { test } from "vitest";
import { readLogOptions } from "../src/options.js";

const levels: LogLevel[] = ["debug", "info", "warning", "error"];

test("Supervisor options default to info and accept each supported level", () => {
	assert.deepEqual(readLogOptions(), { level: "info", invalid: false });
	assert.deepEqual(
		readLogOptions(() => "{}"),
		{ level: "info", invalid: false },
	);
	for (const level of levels) {
		assert.deepEqual(
			readLogOptions(() => JSON.stringify({ log_level: level })),
			{
				level,
				invalid: false,
			},
		);
	}
});

test("invalid options fall back to info without exposing values or read errors", () => {
	for (const read of [
		() => '{"log_level":"dummy-secret',
		() => '{"log_level":"constructor","token":"dummy-secret"}',
		() => "null",
		() => {
			throw new Error("dummy-secret");
		},
	]) {
		assert.deepEqual(readLogOptions(read), { level: "info", invalid: true });
	}
});
