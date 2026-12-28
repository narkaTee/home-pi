FROM node:26-trixie-slim AS workspace
WORKDIR /workspace
COPY package.json package-lock.json .npmrc ./
COPY packages ./packages
COPY apps ./apps

FROM workspace AS build
RUN npm ci \
    && npm run build -w @home-pi/pi-web \
    && npm run build -w @home-pi/pi-runtime \
    && npm run build -w @home-pi/pi-server \
    && npm run build -w @home-pi/app \
    && node apps/home-pi/scripts/build-bundle.mjs

FROM workspace AS production-deps
# pi-runtime declares the SDK we leave external. Workspace code is in the bundle.
RUN npm ci --omit=dev --workspace=@home-pi/pi-runtime \
    && node --input-type=module -e 'import.meta.resolve("@earendil-works/pi-coding-agent")' \
    && if [ -d node_modules/@home-pi ]; then \
        find node_modules/@home-pi -maxdepth 1 -type l -delete; \
    fi \
    && rm -f node_modules/.package-lock.json

FROM node:26-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git gosu openssh-client \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/home-pi/app
ENV NODE_ENV=production
COPY --from=production-deps /workspace/node_modules/ ./node_modules/
COPY --from=build /workspace/apps/home-pi/dist/bundle/ ./
COPY --chmod=755 apps/home-pi/run.sh /usr/local/bin/home-pi
CMD ["/usr/local/bin/home-pi"]
