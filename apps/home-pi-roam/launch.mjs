import { spawn } from "node:child_process";
import { connect, createServer } from "node:net";

// Roam only listens on loopback. Keep the browser's port and headers intact
// through the guest port mapping, including for the /chord WebSocket.
const PORT = 18799;
const sockets = new Set();
const forwarder = createServer((client) => {
	const upstream = connect(PORT, "127.0.0.1");
	sockets.add(client);
	client.on("error", () => upstream.destroy());
	upstream.on("error", () => client.destroy());
	client.on("close", () => {
		sockets.delete(client);
		upstream.destroy();
	});
	client.pipe(upstream).pipe(client);
});

await new Promise((resolve, reject) => {
	forwarder.once("error", reject);
	forwarder.listen(8799, "0.0.0.0", resolve);
});

const roam = spawn(
	"./node_modules/.bin/pi-roam",
	["server", "--dir", "/data/state/roam", "--port", String(PORT)],
	{ stdio: "inherit" },
);

function closeForwarder() {
	forwarder.close();
	for (const socket of sockets) socket.destroy();
}

for (const signal of ["SIGINT", "SIGTERM"]) {
	process.once(signal, () => {
		closeForwarder();
		roam.kill(signal);
	});
}

roam.on("exit", (code) => {
	closeForwarder();
	process.exitCode = code ?? 1;
});
roam.on("error", (error) => {
	closeForwarder();
	console.error(error.message);
	process.exitCode = 1;
});
