# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:24-alpine

# ---- production deps (runs in parallel with build) ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
RUN --mount=type=bind,source=package.json,target=package.json \
    --mount=type=bind,source=package-lock.json,target=package-lock.json \
    --mount=type=bind,source=.npmrc,target=.npmrc \
    --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --prefer-offline --no-audit --no-fund

# ---- build ----
FROM ${NODE_IMAGE} AS build
WORKDIR /app
RUN --mount=type=bind,source=package.json,target=package.json \
    --mount=type=bind,source=package-lock.json,target=package-lock.json \
    --mount=type=bind,source=.npmrc,target=.npmrc \
    --mount=type=cache,target=/root/.npm \
    npm ci --prefer-offline --no-audit --no-fund
COPY . .
# Env vars are validated at build time but read at runtime (not inlined): a placeholder is enough.
RUN DATABASE_URL=postgres://build:build@localhost:5432/build G5API_URL=http://localhost:4010 npm run build

# ---- runtime ----
FROM ${NODE_IMAGE}
WORKDIR /app
ENV NODE_ENV=production PORT=3000 BODY_SIZE_LIMIT=10M
# Least-frequently-changing first for better layer reuse
COPY --from=deps  /app/node_modules ./node_modules
COPY package.json ./
COPY drizzle ./drizzle
COPY scripts ./scripts
COPY --from=build /app/build ./build
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s \
  CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
CMD ["sh", "-c", "node scripts/migrate.js && exec node build"]