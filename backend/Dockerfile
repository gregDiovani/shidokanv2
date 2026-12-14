# Backend pendaftaran (Fastify). Konfigurasi datang dari environment Compose, bukan file .env di image.

# =====================
# BUILD STAGE
# =====================
FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# =====================
# RUN STAGE
# =====================
FROM node:22-bookworm-slim
WORKDIR /app

# Backend menolak start bila TZ bukan UTC; HOST 0.0.0.0 agar bisa dijangkau dari luar container.
ENV NODE_ENV=production \
    TZ=UTC \
    HOST=0.0.0.0 \
    PORT=4000

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/dist ./dist
# Dibaca oleh db:migrate (dist/db/migrate.js -> ../../migrations).
COPY --chown=node:node migrations ./migrations

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/server.js"]
