import { expect, test } from "vitest";
import { sessionUrl } from "./session-client";

test("keeps the ingress prefix in the WebSocket URL", () => {
	expect(
		sessionUrl("https://ha.example/api/hassio_ingress/token/#/settings").href,
	).toBe("wss://ha.example/api/hassio_ingress/token/api/sessions/ws");
});
