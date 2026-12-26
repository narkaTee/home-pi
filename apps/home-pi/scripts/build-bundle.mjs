import { cpSync, rmSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const appDir = fileURLToPath(new URL("../", import.meta.url));
const webDir = dirname(fileURLToPath(import.meta.resolve("@home-pi/pi-web")));
const outdir = join(appDir, "dist/bundle");
const piSdk = "@earendil-works/pi-coding-agent";
const optionalExternals = new Set(["bufferutil", "utf-8-validate"]);

rmSync(outdir, { force: true, recursive: true });
const { metafile } = await build({
	absWorkingDir: appDir,
	entryPoints: ["dist/index.js"],
	outfile: join(outdir, "server.mjs"),
	bundle: true,
	format: "esm",
	platform: "node",
	target: "node26",
	banner: {
		js: 'import { createRequire as __bundleCreateRequire } from "node:module"; const require = __bundleCreateRequire(import.meta.url);',
	},
	external: [piSdk],
	metafile: true,
});

for (const { external, path } of Object.values(metafile.outputs).flatMap(
	({ imports }) => imports,
)) {
	if (
		external &&
		!isBuiltin(path) &&
		path !== piSdk &&
		!optionalExternals.has(path)
	) {
		throw new Error(`Undeclared external in Home Pi bundle: ${path}`);
	}
}

// The bundled pi-web entry resolves assets relative to server.mjs.
cpSync(join(webDir, "dist/client"), join(outdir, "dist/client"), {
	recursive: true,
});
