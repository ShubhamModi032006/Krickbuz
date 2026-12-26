# Stage 1: Install all workspace dependencies and build shared, ui, web, api
FROM node:20-alpine AS builder
WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN rm -f package-lock.json && npm install --no-audit --no-fund

# Copy source and build in dependency order
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/ui packages/ui
COPY apps/web apps/web
COPY apps/api apps/api

RUN npm run build --workspace=@krikbuzz/shared \
 && npm run build --workspace=@krikbuzz/web \
 && npm run build --workspace=@krikbuzz/api

# Stage 2: Production runtime dependencies only
FROM node:20-alpine AS deps
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

# Install production deps (bcrypt compiles native addon if needed)
RUN apk add --no-cache python3 make g++ \
 && npm ci --omit=dev --workspace=@krikbuzz/api --workspace=@krikbuzz/shared --include-workspace-root \
 && apk del python3 make g++

# Stage 3: Final minimal runtime image
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000

RUN addgroup -S krikbuzz && adduser -S krikbuzz -G krikbuzz

COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/web/dist ./apps/web/dist

RUN chown -R krikbuzz:krikbuzz /app
USER krikbuzz

EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/api/dist/server.js"]
