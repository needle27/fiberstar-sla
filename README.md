# FiberStar SLA

Dashboard web untuk memantau countdown SLA tiket gangguan (Next.js + Supabase, siap deploy ke Vercel).
Versi aplikasi macOS asli ada di [`desktop-macos/`](desktop-macos).

## Setup

1. **Supabase**: buat project, lalu jalankan `supabase/schema.sql` di SQL Editor.
2. **Env**: salin `.env.example` ke `.env.local` dan isi:
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (Project Settings → API)
   - `APP_PASSWORD` – password masuk dashboard
   - `SESSION_SECRET` – string acak panjang
3. Jalankan lokal: `npm install && npm run dev`

## Deploy ke Vercel

Import repo di Vercel, tambahkan 4 env var di atas, lalu Deploy. Framework terdeteksi otomatis (Next.js).

> Service role key hanya dipakai di server (route `/api/*`); tabel dilindungi RLS sehingga anon key tidak punya akses.
