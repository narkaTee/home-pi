# pi-web

`@home-pi/pi-web` is the ready-built Home Pi frontend. It exports `publicDir`, the absolute path to the bundled HTML, JavaScript, and CSS. It does not export Solid components or run the Pi backend. Use it with the matching version of [`@home-pi/pi-server`](../pi-server/README.md).

## Serve the bundled UI

If you already [create a server](../pi-server/README.md#start-a-server) with `@home-pi/pi-server`, register `@fastify/static` on that Fastify instance before calling `app.listen()`:

```js
import staticFiles from "@fastify/static";
import { publicDir } from "@home-pi/pi-web";

// app is the Fastify instance returned by createServer().
await app.register(staticFiles, { root: publicDir });
```

The Home Pi and standalone apps mount the frontend this way. You can also serve the files through a reverse proxy. Route the UI's relative `api/` requests and session WebSocket to the backend under the same origin and URL prefix as the UI. Keep the server's access policy in place when serving the frontend.

## Develop the frontend

The frontend uses Solid 2, TypeScript, Vite, and Vitest. It uses file-system routes and builds the assets to `dist/client/`.

```sh
npm run dev -w @home-pi/pi-web    # Vite development server
npm run build -w @home-pi/pi-web
npm run test -w @home-pi/pi-web
```

The development server proxies `/api` to a standalone server on `127.0.0.1:8099`. Production assets use relative paths and hash history to support Home Assistant Ingress prefixes.

## Generate images

Select a profile with an image model to open the image prompt instead of the chat composer. Enter instructions and attach reference images if the model accepts them. **Generate image** opens the saved result, and **New image** starts another request. Saved image sessions can be viewed or deleted but cannot be continued as chat.

To generate and refine images in chat, open the chat profile in Settings and select an **Image generation profile**. The tool is disabled by default. Ask the chat agent to draw something, then follow up with a change such as “add more flames.” The chat can refer to an earlier image without sending its pixels to the chat model. Generated images appear in the transcript and are removed when the chat session is deleted.
