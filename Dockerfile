# syntax=docker/dockerfile:1

# ---- Build stage: full dependencies, compile TypeScript ----
FROM node:20-alpine AS builder
RUN apk add --no-cache openssl && npm install -g pnpm@11.24.0
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY prisma ./prisma
COPY tsconfig.json nest-cli.json ./
COPY src ./src
RUN pnpm prisma generate && pnpm build

# Keep only production dependencies (prisma CLI stays: `prisma migrate deploy` runs from this image)
RUN pnpm prune --prod && pnpm prisma generate

# ---- Production stage ----
FROM node:20-alpine AS production
RUN apk add --no-cache dumb-init openssl
ENV NODE_ENV=production
WORKDIR /app

COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/prisma ./prisma
COPY --from=builder --chown=node:node /app/package.json ./package.json

# Run as the unprivileged user that ships with the node image
USER node

EXPOSE 3000

# /health is served without the /api/v1 prefix
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# dumb-init forwards signals so the app shuts down cleanly
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/main"]
