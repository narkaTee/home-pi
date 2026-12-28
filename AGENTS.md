# Git commits

 - use Conventional Commits.

# Home Assistant integration submodule

When committing integration changes, commit them in `ha-integration` first, then commit the updated submodule pointer in Home Pi. Push `narkaTee/home-pi-integration` before `narkaTee/home-pi` so the parent only points to a commit GitHub can fetch.

# Workflow

- If the HAOS dev VM is running, run `dev/haos sync` after changes that affect the deployed Home Pi app, pi roam app or Home Assistant integration.
- Skip HAOS sync for changes limited to developer tooling, linting, tests, documentation, or repository instructions.
