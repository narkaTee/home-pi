# Home Pi Profiles

Create a **Home Pi Profile** from **New here** in Roam's Global Settings or in an existing workspace. Name it in Roam's creation form, then set the type and model in its Settings. Model availability follows the workspace that contains the profile.

To grant access to a single profile, create a **Viewer** invite with **One use** from that profile's **Share** section. A client can redeem it through Roam's sign-in flow and verify access with an authenticated `GET /x/home-pi/profiles/:workspace/:thing`. The endpoint returns the profile's name and saved type (or `null` for a draft). It does not expose the model, instructions, or credentials. To revoke access, remove the client's grant from the profile or end its Roam sign-in.

The plugin does not execute profiles yet.
