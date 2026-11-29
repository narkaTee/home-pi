FROM node:24-bookworm-slim AS build
WORKDIR /workspace
COPY package.json package-lock.json ./
COPY packages ./packages
COPY apps ./apps
RUN npm ci && npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /workspace/apps/pi-server
ENV NODE_ENV=production
COPY --from=build /workspace/node_modules /workspace/node_modules
COPY --from=build /workspace/packages /workspace/packages
COPY --from=build /workspace/apps/pi-server /workspace/apps/pi-server
CMD ["node", "dist/index.js"]
