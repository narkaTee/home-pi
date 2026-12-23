import { defineConfig } from "vitest/config";

export default defineConfig({
	test: { environment: "node", include: ["dev/test/**/*.test.ts"] },
});
