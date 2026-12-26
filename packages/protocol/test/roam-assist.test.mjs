import assert from "node:assert/strict";
import { test } from "node:test";
import {
	isRoamAssistAnswer,
	isRoamAssistRun,
	isRoamAssistToolCall,
	isRoamAssistToolResult,
} from "@home-pi/protocol/roam-assist";
import fixtures from "./fixtures.json" with { type: "json" };

const validators = {
	RoamAssistRun: isRoamAssistRun,
	RoamAssistToolCall: isRoamAssistToolCall,
	RoamAssistToolResult: isRoamAssistToolResult,
	RoamAssistAnswer: isRoamAssistAnswer,
};

for (const { name, type, frame, valid } of fixtures) {
	test(name, () => assert.equal(validators[type](frame), valid));
}
