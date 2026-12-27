import type { FastifyInstance } from "fastify";
import { getServerLogger } from "./logging.js";

/** Install process signal handlers only in the executable apps. Call before listen. */
export function closeOnSignals(app: FastifyInstance) {
	const logger = getServerLogger(app);
	let closing = false;
	const remove = () => {
		process.off("SIGINT", stop);
		process.off("SIGTERM", stop);
	};
	function stop() {
		if (closing) return;
		closing = true;
		void app
			.close()
			.catch(() => {
				logger("error", "Home Pi shutdown failed.");
				process.exitCode = 1;
			})
			.finally(remove);
	}
	app.addHook("onClose", async () => remove());
	process.on("SIGINT", stop);
	process.on("SIGTERM", stop);
}
