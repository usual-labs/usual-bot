# Usual Bot for the web. Build from the repository root (the page reads the Apple apps' artwork):
#   docker build -f Web/Dockerfile -t usual-bot-web .
FROM node:24-bookworm-slim AS build
WORKDIR /repo
RUN corepack enable
COPY Web/package.json Web/pnpm-lock.yaml Web/.npmrc Web/
RUN cd Web && pnpm install --frozen-lockfile
COPY Config/Shared.xcconfig Config/
COPY scripts/release-numbers.mjs scripts/
COPY Integrations/usual-bot/plugin.yaml Integrations/usual-bot/
COPY Packages/UsualUI/Sources/UsualUI/Resources Packages/UsualUI/Sources/UsualUI/Resources
COPY Web Web
ARG VERSION=0.0.0
ARG BUILD=0
ARG COMMIT=local
# The plugin this release goes with. Empty in an image you build yourself, which installs the newest.
ARG PLUGIN_VERSION=
ARG PLUGIN_REF=
RUN cd Web \
  && USUALBOT_VERSION="$VERSION" USUALBOT_PLUGIN_VERSION="$PLUGIN_VERSION" USUALBOT_PLUGIN_REF="$PLUGIN_REF" pnpm build \
  && printf '{"version":"%s","build":%s,"commit":"%s"}\n' "$VERSION" "$BUILD" "$COMMIT" > version.json \
  && pnpm prune --prod

FROM node:24-bookworm-slim
ARG VERSION=0.0.0
ARG COMMIT=local
# Only images the Web image workflow builds (UPDATES=1) ask bot.usual.dev for a newer one.
ARG UPDATES=0
LABEL org.opencontainers.image.title="Usual Bot for the web" \
      org.opencontainers.image.description="A self-hosted web client for Hermes gateways. Not affiliated with Nous Research." \
      org.opencontainers.image.source="https://github.com/usual-labs/usual-bot" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.version="$VERSION" \
      org.opencontainers.image.revision="$COMMIT"
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 USUALBOT_DATA=/data USUALBOT_UPDATES=$UPDATES
WORKDIR /app
COPY --from=build /repo/Web/package.json /repo/Web/version.json ./
COPY --from=build /repo/Web/node_modules node_modules
COPY --from=build /repo/Web/dist dist
COPY --from=build /repo/Web/dist-server dist-server
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/api/app').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist-server/server/node.js"]
