import {
	DEFAULT_LOG_LEVEL,
	isLogLevel,
	type LogLevel,
} from "@home-pi/pi-server";

export function readLogOptions(read?: () => string): {
	level: LogLevel;
	invalid: boolean;
} {
	if (!read) return { level: DEFAULT_LOG_LEVEL, invalid: false };
	try {
		const options: unknown = JSON.parse(read());
		if (options && typeof options === "object" && !Array.isArray(options)) {
			if (!("log_level" in options))
				return { level: DEFAULT_LOG_LEVEL, invalid: false };
			if (isLogLevel(options.log_level))
				return { level: options.log_level, invalid: false };
		}
	} catch {
		// Parser errors can contain option values. Do not retain the error.
	}
	return { level: DEFAULT_LOG_LEVEL, invalid: true };
}
