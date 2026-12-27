// Dependency order. Applications and the private Roam plugin are not published.
export const npmWorkspaces = ["protocol", "pi-runtime", "pi-server", "pi-web"];
export const npmPackageNames = npmWorkspaces.map((name) => `@home-pi/${name}`);
