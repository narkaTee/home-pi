import { expect, test, vi } from "vitest";
import { connectSessions, sessionUrl } from "./session-client";
import { mockSessionSocket } from "./test-utils/session-socket";

test("keeps the ingress prefix in the WebSocket URL", () => {
	expect(
		sessionUrl("https://ha.example/api/hassio_ingress/token/#/settings").href,
	).toBe("wss://ha.example/api/hassio_ingress/token/api/sessions/ws");
});

test("dispatches only validated event frames", async () => {
	const sockets = mockSessionSocket();
	const onEvent = vi.fn();
	const client = connectSessions({
		open: () => {},
		close: () => {},
		event: onEvent,
	});
	try {
		await Promise.resolve();
		const socket = sockets[0];
		socket.frame({
			kind: "event",
			type: "session_updated",
			profileId: "default",
			busy: "yes",
		});
		socket.frame({
			kind: "event",
			type: "session_updated",
			profileId: "default",
			busy: true,
		});
		expect(onEvent).toHaveBeenCalledTimes(1);
		expect(onEvent).toHaveBeenCalledWith({
			kind: "event",
			type: "session_updated",
			profileId: "default",
			busy: true,
		});
		await expect(
			client.request({
				op: "turn",
				profileId: "default",
				sessionId: "session",
				text: " ",
			}),
		).rejects.toThrow("Invalid session command");
		expect(socket.commands).toEqual([]);
	} finally {
		client.close();
		vi.unstubAllGlobals();
	}
});
