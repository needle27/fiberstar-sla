# FiberStar SLA

Dashboard web untuk memantau countdown SLA tiket gangguan (Next.js + Upstash Redis, siap deploy ke Vercel).
Versi aplikasi macOS asli ada di [`desktop-macos/`](desktop-macos).

## Setup

1. **Upstash Redis**:
   - **Lewat Vercel Marketplace (paling mudah):** buka project di Vercel → tab **Storage** → **Create Database** → pilih **Upstash Redis** (env var otomatis terisi).
   - **Atau manual:** buat database gratis di [console.upstash.com](https://console.upstash.com), lalu salin **REST URL** dan **REST Token**.
2. **Env**: salin `.env.example` ke `.env.local` dan isi:
   - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (kosongkan saat dev lokal untuk memakai file `.data/incidents.json`)
   - `APP_PASSWORD` – password masuk dashboard
   - `SESSION_SECRET` – string acak panjang
3. Jalankan lokal: `npm install && npm run dev`

## Deploy ke Vercel

Import repo di Vercel, hubungkan Upstash Redis (otomatis mengisi `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`), lalu tambahkan `APP_PASSWORD` dan `SESSION_SECRET`. Framework terdeteksi otomatis (Next.js).
