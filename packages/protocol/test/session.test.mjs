import assert from "node:assert/strict";
import { test } from "node:test";
import {
	isSessionCommand,
	isSessionPiEvent,
	isSessionServerFrame,
	isSessionTurnOutcome,
} from "@home-pi/protocol/session";
import fixtures from "./session-fixtures.json" with { type: "json" };

const validators = {
	command: isSessionCommand,
	frame: isSessionServerFrame,
	pi_event: isSessionPiEvent,
	outcome: isSessionTurnOutcome,
};

for (const { name, type, frame, valid } of fixtures) {
	test(name, () => assert.equal(validators[type](frame), valid));
}
