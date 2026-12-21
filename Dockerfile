# Multi-stage Dockerfile for subdrop (VERIFY A10)
# NOTE: App server only — no Claude CLI and no Chromium/MP4/PDF export inside this image.
# Configure an API key (Anthropic/OpenAI/Gemini) or Ollama URL when running in Docker.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/package.json
COPY packages/element/package.json packages/element/package.json
COPY packages/react/package.json packages/react/package.json
RUN npm ci
COPY . .
RUN npm run build && npm run build:packages

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-pip ca-certificates \
    && pip3 install --no-cache-dir --break-system-packages yt-dlp \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV SUBDROP_ALLOW_NONLOOPBACK_BIND=1
ENV PORT=8830
ENV SUBDROP_DATA_DIR=/home/node/.subdrop

COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/package.json
COPY packages/element/package.json packages/element/package.json
COPY packages/react/package.json packages/react/package.json
RUN npm ci --omit=dev

COPY --from=build /app/dist ./dist
COPY --from=build /app/bin ./bin
COPY --from=build /app/server ./server
COPY --from=build /app/packages ./packages
COPY --from=build /app/fixtures ./fixtures
COPY --from=build /app/docs/openapi.yaml ./docs/openapi.yaml
COPY LICENSE NOTICE THIRD_PARTY_NOTICES.md ./

RUN mkdir -p /home/node/.subdrop && chmod 700 /home/node/.subdrop && chown -R node:node /home/node/.subdrop /app
USER node
EXPOSE 8830
CMD ["node", "bin/subdrop.mjs", "start", "--no-open"]
