import solid from "@solidjs/vite-plugin";
import { fileRoutes } from "filesystem-routing/vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
	base: "./",
	plugins: [solid({ start: true, extensions: [".jsx", ".tsx"] }), fileRoutes()],
	server: { proxy: { "/api": "http://127.0.0.1:8099" } },
	test: { environment: "jsdom", setupFiles: ["./vitest-setup.ts"] },
});
