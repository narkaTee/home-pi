# Changelog

## Unreleased

- Run Pi on Home Assistant OS with an administrator-only web interface. Supervisor 2026.10.4 or later is required for Ingress.
- Configure shared providers and persistent profiles with separate workspaces and per-profile packages. Start a new session after changing profile settings or packages.
- Chat in persistent sessions, attach images when the model supports them, and press Enter to send or Shift+Enter for a new line.
- Generate images with a configured image model, or enable an image generation profile to create and refine images in chat. Deleting a session also removes its generated images.
- Connect profiles to Assist conversations and AI Tasks through the separate Home Pi integration. Assist can use exposed devices and per-agent system prompts when the bridge token is configured. AI Tasks support data generation, image attachments, and image generation with compatible models.
- Set environment variables shared by all profiles in **Settings → Server → Environment**. Changes apply immediately, although extensions that cache values may need a restart.
- Choose the app log level from the Home Assistant Configuration tab and restart the app to apply it.
