# OpsDeck Web — static SPA behind nginx
# Coolify: Base Directory = repository root (.), Dockerfile = apps/web/Dockerfile
# Build arg VITE_API_URL is required (e.g. https://api.opsdeck.pk/api/v1)
#
# Install only web + @repo/ui workspaces (not apps/api or apps/mobile).
# Vite aliases @repo/ui → packages/ui; ui deps (tailwind-merge, clsx, recharts)
# must be installed via --workspace=@repo/ui.

FROM node:22.18.0-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY packages/ui/package.json ./packages/ui/package.json
COPY packages/shared/package.json ./packages/shared/package.json
COPY packages/config/package.json ./packages/config/package.json

RUN npm ci --workspace=web --workspace=@repo/ui --include-workspace-root \
  --ignore-scripts

COPY packages ./packages
COPY apps/web ./apps/web

# Coolify / docker build --build-arg VITE_API_URL=https://api.example.com/api/v1
ARG VITE_API_URL
ENV VITE_API_URL=$VITE_API_URL

WORKDIR /app/apps/web
RUN if [ -z "$VITE_API_URL" ]; then \
      echo "ERROR: VITE_API_URL build-arg is required (e.g. https://api.opsdeck.pk/api/v1)" >&2; \
      exit 1; \
    fi \
  && npm run build \
  && grep -R --fixed-strings "$VITE_API_URL" dist >/dev/null \
  || (echo "ERROR: built assets do not contain VITE_API_URL=$VITE_API_URL" >&2; exit 1)

FROM nginx:1.27-alpine AS runner
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
