# A Soundwave server. Build it from the repository's root:
#   docker build -f apps/server/Dockerfile -t soundwave-server .
#   docker run -p 7420:7420 -v soundwave-data:/data soundwave-server
# A fixed Node release, so the same image is built every time; raised by hand (24.7 or newer).
FROM node:24.22.2-slim AS install

WORKDIR /app
RUN npm install -g pnpm@12.10.1
# The workspace's own lockfile, installed as it is: the same ws every build. Only the server and the
# packages it runs with are here, so only their dependencies are installed.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY packages/core/package.json packages/core/
COPY packages/brand/package.json packages/brand/
RUN pnpm install --frozen-lockfile --prod --filter-prod @soundwave/server...

FROM node:24.22.2-slim

WORKDIR /app
COPY --from=install /app ./
COPY packages/core/src packages/core/src
# The pictures and typeface of the page an invite link opens (apps/server/src/joinPage.ts).
COPY packages/brand/band/duo.webp packages/brand/band/bass.webp packages/brand/band/
COPY packages/brand/fonts packages/brand/fonts
COPY apps/server/src apps/server/src

RUN mkdir /data && chown node /data
ENV SOUNDWAVE_DATA=/data PORT=7420 NODE_ENV=production
VOLUME /data
EXPOSE 7420
# Healthy once it answers, database included (Docker and Coolify wait for it before sending players).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3   CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 7420) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
USER node
CMD ["node", "apps/server/src/main.ts"]
