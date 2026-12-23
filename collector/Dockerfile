# One-off, isolated collector image. Playwright version pinned to match package.json.
# Image name: korean-recipes-collector:local (see docker-compose.yml). Removed by scripts/cleanup-docker.sh.
FROM mcr.microsoft.com/playwright:v1.66.1-noble

LABEL project="korean-recipes"
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY src ./src
COPY seeds.txt ./seeds.txt
COPY fixtures ./fixtures

# raw/ is bind-mounted at /data/raw by docker-compose; nothing secret is baked into the image.
ENV NODE_ENV=production
USER pwuser
# collect.mjs runs the KR-exit gate (vpn-check) itself and aborts (non-zero) before any request if it fails.
ENTRYPOINT ["node", "src/collect.mjs", "--seeds", "/app/seeds.txt", "--out", "/data/raw"]
