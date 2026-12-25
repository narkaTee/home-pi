# pi-web

The frontend uses Solid 2, TypeScript, Vite and Vitest. Its basic project shape uses file-system routes and produces static assets in `dist/client/`. The Home Pi and standalone apps mount those assets alongside the API server.

```sh
npm run dev -w @home-pi/pi-web    # Vite development server
npm run build -w @home-pi/pi-web
npm run test -w @home-pi/pi-web
```

The development server proxies `/api` to a standalone server on `127.0.0.1:8099`. Production assets use relative paths and hash history to support Home Assistant ingress prefixes.

Select a profile with an image model to open the image prompt instead of the chat composer. Enter instructions and attach reference images if the model accepts them. **Generate image** opens the saved result, and **New image** starts another request. Saved image sessions can be viewed or deleted but cannot be continued as chat.

To generate and refine images in chat, open the chat profile in Settings and select an **Image generation profile**. The tool is disabled by default. Ask the chat agent to draw something, then follow up with a change such as “add more flames.” The chat can refer to an earlier image without sending its pixels to the chat model. Generated images appear in the transcript and are removed when the chat session is deleted.
