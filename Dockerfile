# syntax=docker/dockerfile:1

# ---- dependencies -----------------------------------------------------------
FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- build the web UI -------------------------------------------------------
FROM deps AS build
COPY tsconfig.web.json vite.config.ts ./
COPY web ./web
COPY shared ./shared
RUN npm run build

# ---- runtime ----------------------------------------------------------------
FROM node:24-slim AS runtime

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    WIRE_DATA_DIR=/data

# gosu lets the entrypoint drop from root to PUID:PGID (the Unraid convention).
RUN apt-get update \
 && apt-get install -y --no-install-recommends gosu \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY shared ./shared
COPY tsconfig.server.json ./
COPY --from=build /app/dist ./dist
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh

RUN chmod 755 /usr/local/bin/entrypoint.sh \
 && mkdir -p /data \
 && chown node:node /data

EXPOSE 8787
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
# Same as "npm start", but node stays PID 1 so SIGTERM reaches the app's shutdown handler.
CMD ["node", "--import", "tsx", "server/index.ts"]
