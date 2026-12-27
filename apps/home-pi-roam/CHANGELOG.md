# Changelog

## Unreleased

- Run Pi Roam with the bundled Home Pi Profiles plugin in the local HAOS development VM. This preview does not provide Ingress or a TLS proxy, so do not expose its port on a LAN-facing installation.
- Create a Home Pi Profile in Roam and pair it with the separate Home Pi integration for Assist conversations and exposed device control. AI Tasks are not supported.
- Assist follow-ups reuse a private Roam session. New sessions are grouped under a **Home Pi** child workspace and named from the first message. Separate conversations can run concurrently.
- Revoking a profile grant blocks new Assist turns, while an already authorized turn can finish using its offered tools.
