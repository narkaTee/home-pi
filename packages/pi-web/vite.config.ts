import solid from "@solidjs/vite-plugin";
import { fileRoutes } from "filesystem-routing/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
	base: "./",
	plugins: [solid({ start: true, extensions: [".jsx", ".tsx"] }), fileRoutes()],
	server: {
		proxy: {
			"/api": {
				target: process.env.VITE_BACKEND_URL || "http://127.0.0.1:8099",
				ws: true,
			},
		},
	},
	test: {
		environment: "jsdom",
		include: ["src/**/*.test.{ts,tsx}"],
		setupFiles: ["./vitest-setup.ts"],
	},
});
