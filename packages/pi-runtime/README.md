# @home-pi/pi-runtime

Creates and manages Pi coding-agent SDK sessions from profiles. It resolves the selected model, prompt, tools, extensions, MCP connections and other applicable Pi settings. It exposes session operations and events without depending on HTTP, a frontend, or Home Assistant.

A profile is configuration, not a running agent. A new profile has no tools, extensions or MCP connections enabled by default. Profiles are trusted configuration, not security isolation boundaries
