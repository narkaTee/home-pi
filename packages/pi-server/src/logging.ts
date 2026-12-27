import type { FastifyInstance } from "fastify";

const priorities = { debug: 0, info: 1, warning: 2, error: 3 } as const;

export type LogLevel = keyof typeof priorities;
export type Logger = (level: LogLevel, message: string) => void;
export type ConfigurableLogger = Logger & {
	updateLevel(level: LogLevel): void;
};
export const DEFAULT_LOG_LEVEL = "info";

export function isLogLevel(value: unknown): value is LogLevel {
	return typeof value === "string" && Object.hasOwn(priorities, value);
}

export function createLogger(
	minimumLevel: LogLevel = DEFAULT_LOG_LEVEL,
	write: Logger = (level, message) => {
		if (level === "error") console.error(message);
		else if (level === "warning") console.warn(message);
		else console.log(message);
	},
): ConfigurableLogger {
	let threshold = priorities[minimumLevel];
	const log: Logger = (level, message) => {
		if (priorities[level] >= threshold)
			write(level, `${new Date().toISOString()} [${level}] ${message}`);
	};
	return Object.assign(log, {
		updateLevel(level: LogLevel) {
			threshold = priorities[level];
		},
	});
}

const serverLoggers = new WeakMap<FastifyInstance, Logger>();

export function registerHttpLogging(
	app: FastifyInstance,
	logger: Logger,
	connectionPath: string,
) {
	serverLoggers.set(app, logger);
	app.addHook("onResponse", async (request, reply) => {
		const route = request.routeOptions.url;
		if (reply.statusCode >= 500) {
			// Use the server-generated ID and route pattern, never the raw URL.
			logger(
				"error",
				`Request ${request.id}: ${request.method} ${route ?? "(unknown route)"} returned HTTP ${reply.statusCode}.`,
			);
		} else if (route === connectionPath) {
			logger(
				"debug",
				`Integration connection check returned HTTP ${reply.statusCode}.`,
			);
		}
	});
}

export function getServerLogger(app: FastifyInstance): Logger {
	return serverLoggers.get(app) ?? createLogger();
}
