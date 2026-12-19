# ==========================================
# STAGE 1: Build Stage
# ==========================================
FROM node:20-alpine AS builder

WORKDIR /app

# Install native compilation dependencies
RUN apk add --no-cache libc6-compat gcompat python3 make g++

# Copy dependency manifests
COPY package*.json tsconfig.json tailwind.config.js ./

# Install dependencies for compilation
RUN npm ci

# Copy static assets and source files
COPY public ./public
COPY src ./src
COPY assets ./assets

# Compile TypeScript to JavaScript and copy assets
RUN npm run build

# Prune devDependencies for a lean production footprint
RUN npm prune --omit=dev

# ==========================================
# STAGE 2: Production Runtime Environment
# ==========================================
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=10000

# Install system libraries for canvas, native audio transcoding (ffmpeg), yt-dlp, and health utilities
RUN apk add --no-cache libc6-compat gcompat ffmpeg yt-dlp wget ca-certificates

# Security: Create non-root system user
RUN addgroup -S nexusgroup && adduser -S nexususer -G nexusgroup

# Copy compiled artifacts, public assets, and production dependencies
COPY --chown=nexususer:nexusgroup package*.json ./
COPY --chown=nexususer:nexusgroup --from=builder /app/node_modules ./node_modules
COPY --chown=nexususer:nexusgroup --from=builder /app/dist ./dist
COPY --chown=nexususer:nexusgroup --from=builder /app/public ./public
COPY --chown=nexususer:nexusgroup assets ./assets

# Ensure app directories and data storage are writable by non-root user
RUN mkdir -p /app/data && chown -R nexususer:nexusgroup /app

# Switch to non-privileged user
USER nexususer

# Expose Fastify REST API port
EXPOSE 10000

# Health check to monitor container status
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:10000/health || exit 1

# Start Application Engine
CMD ["node", "dist/index.js"]
