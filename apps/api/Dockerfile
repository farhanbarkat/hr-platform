# OpsDeck API — production image for Coolify / Docker
# Build context: apps/api (Coolify "Base Directory" = apps/api)
# Node 22 matches EAS / local tooling.

FROM node:22.18.0-bookworm-slim AS deps
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json ./
# Prefer a lockfile when present; fall back to package.json install for workspace layouts.
COPY package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi

FROM node:22.18.0-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=5000

RUN groupadd --system --gid 1001 opsdeck \
  && useradd --system --uid 1001 --gid opsdeck --home-dir /app --shell /usr/sbin/nologin opsdeck

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY app.js ./
COPY src ./src
RUN mkdir -p public/uploads public/temp Public/uploads Public/temp \
  && chown -R opsdeck:opsdeck /app

USER opsdeck

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--experimental-json-modules", "src/server.js"]
