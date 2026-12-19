# FiberStar SLA — Next.js 15 (App Router), server app untuk preview FreeMilk.
# Build: npm ci + next build. Start: next start di 0.0.0.0:$PORT (default 8080).
FROM node:22-slim

ENV NEXT_TELEMETRY_DISABLED=1

WORKDIR /app

# Pasang dari lockfile agar versi sama dengan CI (devDependencies ikut terpasang:
# `pg` dan `typescript` dibutuhkan saat build).
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
EXPOSE 8080

# Shell form: $PORT dari FreeMilk dibaca saat start. Bila kunci FreeMilk belum
# diisi, preview memakai nilai sementara: STORAGE_BACKEND=file (data reset saat
# container restart), SESSION_SECRET acak, dan APP_PASSWORD=fiberstar2026.
CMD sh -c 'export STORAGE_BACKEND="${STORAGE_BACKEND:-file}"; export SESSION_SECRET="${SESSION_SECRET:-$(node -e "process.stdout.write(require(\"crypto\").randomBytes(32).toString(\"base64\"))")}"; export APP_PASSWORD="${APP_PASSWORD:-fiberstar2026}"; exec npm start -- -H 0.0.0.0 -p "${PORT:-8080}"'
