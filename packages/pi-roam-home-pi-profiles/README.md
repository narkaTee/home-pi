# Home Pi Profiles

Create a **Home Pi Profile** from **New here** in Roam's Global Settings or in an existing workspace. Name it in Roam's creation form, then set the type and model in its Settings. Model availability follows the workspace that contains the profile.

To grant access to a single profile, create a **Viewer** invite with **One use** from that profile's **Share** section. A client can redeem it through Roam's sign-in flow and verify access with an authenticated `GET /x/home-pi/profiles/:workspace/:thing`. The endpoint returns the profile's name and saved type (or `null` for a draft). It does not expose the model, instructions, or credentials. To revoke access, remove the client's grant from the profile or end its Roam sign-in.

Home Assistant uses `GET /x/home-pi/profiles/:workspace/:thing/conversation/ws` as an authenticated WebSocket upgrade. Each socket runs one request. HA sends the text and tool offer, Roam sends `tool_call` frames, and HA executes offered tools and returns `tool_result` frames. The bearer sign-in and the profile grant are checked before the run and before each tool call. An action already sent to Home Assistant may have completed even if the connection drops. Roam returns a final reply or safe error. Home Pi does not replay actions.

Each HA conversation uses one private native Roam session named **Home Pi Assist** under the profile's workspace. The server stores the session link by paired sign-in, profile, and HA conversation ID. On the first turn it can use recent dialogue supplied by HA; follow-ups add only the new user message to the native transcript. Clients that omit a conversation ID still get a new session per request. The paired HA viewer does not get access to the session, and each turn authorizes only its own offered tools.

The session uses the profile's saved model and instructions. Roam handles provider registration and authorization just as it does for other native sessions. Home Pi does not fall back to a different model. The session agent can only use the Assist dispatcher, which accepts only the tools that HA offered for this request. If HA offers no tools, the agent has none.
