# FiberStar SLA

Dashboard web untuk memantau countdown SLA tiket gangguan (Next.js + Upstash Redis, siap deploy ke Vercel).

## Setup

1. **Upstash Redis**:
   - **Lewat Vercel Marketplace (paling mudah):** buka project di Vercel → tab **Storage** → **Create Database** → pilih **Upstash Redis** (env var otomatis terisi).
   - **Atau manual:** buat database gratis di [console.upstash.com](https://console.upstash.com), lalu salin **REST URL** dan **REST Token**.
2. **Env**: salin `.env.example` ke `.env.local` dan isi:
   - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (kosongkan saat dev lokal untuk memakai file `.data/incidents.json`)
   - `APP_PASSWORD` – password masuk dashboard
   - `SESSION_SECRET` – string acak panjang
3. Jalankan lokal: `npm install && npm run dev`

## Manajemen tim

Tombol **Teams** di dashboard menyimpan daftar tim lapangan di Redis key `fiberstar:teams`, atau di `.data/teams.json` saat dev lokal tanpa Redis. Tiap tim punya **kode** (mis. `JK2-FO3`) yang dipakai sebagai foreign key di tiket (`tim`) dan **nama** manusia (mis. `FAHIZAL`) untuk tampilan. Kode yang muncul di tiket otomatis masuk daftar, dan mengganti kode ikut memindahkan tiketnya.

## Deploy ke Vercel

Import repo di Vercel, hubungkan Upstash Redis (otomatis mengisi `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`), lalu tambahkan `APP_PASSWORD` dan `SESSION_SECRET`. Framework terdeteksi otomatis (Next.js).

## Rencana perbaikan UI

Rencana perbaikan tampilan (filter, komponen, token warna, pemeriksaan kelas) ada di [docs/ui-refactor-plan.md](docs/ui-refactor-plan.md). Dokumen ini internal, tidak muncul di aplikasi.

## Struktur kode

Peta folder, pembagian tanggung jawab, dan alur data tersedia di [docs/architecture.md](docs/architecture.md).
