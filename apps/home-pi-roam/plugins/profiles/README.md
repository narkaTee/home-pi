# Home Pi Profiles

Create a **Home Pi Profile** from **New here** in Roam's Global Settings or in an existing workspace. Name it in Roam's creation form, then set the type and model in its Settings. Model availability follows the workspace that contains the profile.

To grant access to a single profile, create a **Viewer** invite with **One use** from that profile's **Share** section. A client can redeem it through Roam's sign-in flow and verify access with an authenticated `GET /x/home-pi/profiles/:workspace/:thing`. The endpoint returns the profile's name and saved type (or `null` for a draft). It does not expose the model, instructions, or credentials. To revoke access, remove the client's grant from the profile or end its Roam sign-in.

Home Assistant uses `GET /x/home-pi/profiles/:workspace/:thing/conversation/ws` as an authenticated WebSocket upgrade. Each socket runs one request. HA sends the text and tool offer, Roam sends `tool_call` frames, and HA executes offered tools and returns `tool_result` frames. The bearer sign-in and the profile grant are checked before the run and before each tool call. An action already sent to Home Assistant may have completed even if the connection drops. Roam returns a final reply or safe error. Runs are not replayed or stored as transcripts.

The runner uses the profile’s saved model and instructions. It does not fall back to a different model or support custom provider connection overrides.
