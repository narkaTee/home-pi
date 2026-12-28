FROM node:26.15.1-trixie-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git gosu openssh-client \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --user-group --home-dir /data/home roam

WORKDIR /opt/home-pi-roam
COPY runtime/package.json runtime/package-lock.json .npmrc ./
RUN npm ci --omit=dev

COPY plugins/profiles/ ./plugins/profiles/
RUN npm --prefix plugins/profiles --userconfig /opt/home-pi-roam/.npmrc install --omit=dev --omit=peer --no-package-lock --no-audit --no-fund \
    && rm .npmrc
COPY policy.json /etc/pi/pi.json
COPY launch.mjs ./
COPY --chmod=755 run.sh /usr/local/bin/home-pi-roam

CMD ["/usr/local/bin/home-pi-roam"]
