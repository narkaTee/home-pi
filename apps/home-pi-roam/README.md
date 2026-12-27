# Home Pi Roam

**Highly experimental.** This app is only supported in the local Home Assistant OS development VM. It runs [Pi Roam](https://pi.dev/roam) with the bundled [Home Pi Profiles plugin](../../packages/pi-roam-home-pi-profiles/).

The development setup exposes Roam only on your machine’s loopback interface. Local sign-in works over HTTP. Remote sign-in requires HTTPS, and this app does not provide it. For remote use, run Pi Roam standalone over HTTPS and install the Home Pi Profiles plugin.

The separate [Home Pi integration](https://github.com/narkaTee/home-pi-integration) pairs with a Roam profile for Assist conversations. AI Tasks are not supported.

See the **Documentation** tab for local setup and pairing.
