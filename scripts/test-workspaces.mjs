import concurrently from "concurrently";

const suites = [
	{ name: "pi-web", command: "npm test -w @home-pi/pi-web" },
	{ name: "pi-runtime", command: "npm test -w @home-pi/pi-runtime" },
	{ name: "pi-server", command: "npm test -w @home-pi/pi-server" },
	{ name: "app", command: "npm test -w @home-pi/app" },
	{
		name: "standalone-server",
		command: "npm test -w @home-pi/standalone-server",
	},
	{ name: "protocol", command: "npm test -w @home-pi/protocol" },
	{ name: "roam-profiles", command: "npm test -w home-pi-profiles" },
	{ name: "dev", command: "npm run test:dev" },
];

const ci = ![undefined, "", "false", "0"].includes(process.env.CI);
const maxProcesses = ci ? 2 : suites.length;
if (ci)
	console.log(`Running up to ${maxProcesses} test suites at a time in CI.`);

try {
	await concurrently(suites, { maxProcesses }).result;
} catch (error) {
	// Concurrently has already logged each failed command and its exit code.
	if (!Array.isArray(error)) throw error;
	process.exitCode = 1;
}
