import { readFileSync } from "node:fs";
import { websocket } from "./api.mjs";

const [, , base, tokenFile, port] = process.argv;
const devHttpPort = Number(port);
if (
	!base ||
	!tokenFile ||
	!Number.isInteger(devHttpPort) ||
	devHttpPort < 1024 ||
	devHttpPort > 65535
) {
	throw new Error(
		"Usage: node dev/helpers/haos/roam.mjs HA_URL TOKEN_FILE ROAM_PORT",
	);
}

const token = readFileSync(tokenFile, "utf8").trim();
await websocket(base, token, (call) =>
	call("supervisor/api", {
		endpoint: "/addons/local_home_pi_roam/options",
		method: "post",
		data: { options: {}, network: { "8799/tcp": devHttpPort } },
	}),
);
