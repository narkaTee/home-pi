import { defineConfig } from "vitest/config";

export default defineConfig({
	ssr: { noExternal: ["@home-pi/pi-server", "@home-pi/pi-runtime"] },
	test: { environment: "node", include: ["test/**/*.test.ts"] },
});
