# syntax=docker/dockerfile:1.7

# Stage 1: Build Vite SPA & bundle Fastify API + DB migration runner on Node 24 (required for node:crypto argon2)
FROM node:24-alpine AS builder
WORKDIR /workspace

COPY package.json package-lock.json tsconfig.base.json tsconfig.tools.json ./
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci

COPY packages/contracts ./packages/contracts
COPY apps/api ./apps/api
COPY apps/web ./apps/web
COPY data/synthetic ./data/synthetic
COPY scripts ./scripts

RUN npm run build \
  && ./node_modules/.bin/esbuild apps/api/src/start.ts \
       --bundle \
       --platform=node \
       --target=node24 \
       --format=esm \
       --external:fastify \
       --external:@fastify/cors \
       --external:@fastify/rate-limit \
       --external:pg \
       --external:zod \
       --outfile=/out/api/start.mjs \
  && ./node_modules/.bin/esbuild scripts/migrate.ts \
       --bundle \
       --platform=node \
       --target=node24 \
       --format=esm \
       --external:pg \
       --outfile=/out/api/migrate.mjs

# Stage 2: Production Fastify API runtime (Node 24 Alpine, non-root `node` user)
FROM node:24-alpine AS api
WORKDIR /app

ENV NODE_ENV=production \
    API_HOST=0.0.0.0 \
    API_PORT=3001 \
    SWMUSIC_REPORTS_DIR=/app/reports

COPY package.json package-lock.json ./
COPY packages/contracts/package.json ./packages/contracts/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=builder --chown=node:node /out/api ./api
COPY --chown=node:node db/migrations ./db/migrations
COPY --chown=node:node data/sql ./data/sql
COPY --chown=node:node reports/*.json ./reports/

USER node
EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=4s --start-period=15s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.API_PORT || 3001) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "/app/api/start.mjs"]

# Stage 3: Production Nginx reverse proxy + static SPA bundle
FROM nginx:1.27-alpine AS web
RUN mkdir -p /var/cache/nginx/artwork /etc/nginx/certs \
  && chown -R nginx:nginx /var/cache/nginx
COPY deploy/nginx/swmusic.conf /etc/nginx/nginx.conf
COPY --from=builder /workspace/apps/web/dist /usr/share/nginx/html
EXPOSE 80 443
