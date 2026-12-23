import { cleanup, render } from "@solidjs/testing-library";
import { afterEach, vi } from "vitest";
import App from "../App";
import { mockAppApi } from "./app-api";
import { mockSessionSocket } from "./session-socket";

export function renderApp(
	hash = "#/",
	apiOptions?: Parameters<typeof mockAppApi>[0],
) {
	window.location.hash = hash;
	const fetch = mockAppApi(apiOptions);
	const sockets = mockSessionSocket();
	vi.stubGlobal("scrollTo", vi.fn());
	render(() => <App />);
	return { sockets, fetch };
}

export function cleanUpWebTests() {
	afterEach(() => {
		cleanup();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});
}
