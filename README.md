# TRIDENT JKT

Dashboard operasional untuk memantau countdown SLA tiket gangguan fiber: sisa waktu terhadap target, penanda tiket berstatus Over SLA, dan KPI 95% per tim di area JAK1.

Next.js 15 (App Router) + TypeScript, deploy ke Vercel. Penyimpanan produksi **Supabase PostgreSQL** (database saja, tanpa Supabase Auth). Mode Redis dan file tersedia untuk transisi dan pengembangan lokal.

## Fitur

- Countdown SLA per tiket; waktu jeda (hold) tidak dihitung ke SLA berjalan.
- Papan KPI dan peringkat tim berdasarkan persentase tiket yang memenuhi SLA.
- Parsing pesan WhatsApp dengan pratinjau sebelum tiket disimpan (cadangan manual), plus ingest otomatis dari satu grup & pengirim tertentu lewat collector terpisah — lihat [`docs/runbook-wa-ingest.md`](docs/runbook-wa-ingest.md).
- Peran dan cakupan area: Superuser, City Leader, dan PIC Area hanya melihat data areanya.
- Kelola tim dan akun dari aplikasi, termasuk reset password dan penonaktifan akun.
- City Leader dan Superuser dapat menghapus tiket secara permanen.
- Ganti password sendiri dari halaman Pengaturan, plus kewajiban ganti password saat login pertama.
- Antrean offline: perubahan tersimpan di browser dan dikirim ulang saat koneksi kembali.
- PWA yang bisa dipasang ke layar utama, tema terang/gelap, pengingat SLA, dan ekspor CSV.

## Prasyarat

- Node.js 22 atau lebih baru.
- Akun [Supabase](https://supabase.com) dan akun [Vercel](https://vercel.com) untuk deploy.

## 1. Siapkan database Supabase

1. Buat project baru di [supabase.com/dashboard](https://supabase.com/dashboard). Catat **project ref** dan password database yang kamu set saat membuat project.
2. Buka **SQL Editor**, tempel seluruh isi [`db/migrations/001_init.sql`](db/migrations/001_init.sql), lalu **Run**. Skrip ini membuat tabel `areas`, `users`, `teams`, `incidents`, dan `login_attempts`, plus indeks dan pengamanan akses.
3. Buka **Project Settings → Database → Connection string** dan salin **Connection pooling**:

   ```text
   postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require
   ```

   Pakai port `6543` (transaction pooler) karena aplikasi berjalan serverless. Ganti `<password>` dengan password database. Jangan beri awalan `NEXT_PUBLIC_`.

Jalankan migrasi di database staging/preview dulu bila ada, lalu di produksi. Skrip memakai `IF NOT EXISTS`, jadi aman diulang.

## 2. Menjalankan lokal

```bash
npm install
cp .env.example .env.local   # lalu isi nilainya
npm run dev
```

Isi `.env.local` minimal:

```dotenv
STORAGE_BACKEND=postgres
DATABASE_URL=postgresql://postgres.<ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require
DATA_NAMESPACE=dev
SESSION_SECRET=<string-acak-panjang>
APP_PASSWORD=<password-awal-superadmin>
```

Buka http://localhost:3000, masuk sebagai `superadmin` dengan `APP_PASSWORD`.

Membuat `SESSION_SECRET`:

```bash
openssl rand -base64 32
```

Bila `STORAGE_BACKEND`, `DATABASE_URL`, dan kredensial Redis semuanya kosong, aplikasi memakai backend `file` dan menulis ke `.data/*.json` — hanya untuk mencoba tanpa database, jangan dipakai di produksi.

Perintah lain:

```bash
npm run typecheck   # tsc --noEmit
npm run build       # build produksi
```

## 3. Deploy ke Vercel

1. Import repo ke Vercel; framework terdeteksi otomatis.
2. Tambahkan Environment Variables untuk **Production** (dan **Preview** bila perlu, dengan `DATA_NAMESPACE=preview`):
   - `STORAGE_BACKEND=postgres`
   - `DATABASE_URL` (connection pooler Supabase)
   - `DATA_NAMESPACE=production`
   - `SESSION_SECRET`
   - `APP_PASSWORD`
3. Deploy, masuk sebagai `superadmin`, buka halaman **Akun**, lalu aktifkan akun tim dan atur password masing-masing.

**Migration SQL tidak dijalankan otomatis saat deploy.** Jalankan sekali di SQL Editor Supabase sebelum deploy pertama. Setelah pembaruan yang menambah kolom database, jalankan kembali `db/migrations/001_init.sql`; skripnya aman diulang.

## Variabel lingkungan

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `STORAGE_BACKEND` | ya di produksi | `postgres`, `redis`, atau `file`. Kosong berarti deteksi otomatis: ada kredensial Redis → `redis`, ada `DATABASE_URL` → `postgres`, selain itu `file`. Isi eksplisit `postgres` agar tidak bergantung pada deteksi. |
| `DATABASE_URL` | untuk `postgres` | Connection string Supabase, pakai pooler port `6543`. Server-only. |
| `DATABASE_SSL` | tidak | `true`/`false` untuk memaksa SSL. Default aktif untuk host Supabase dan di Vercel. |
| `PG_POOL_MAX` | tidak | Ukuran pool koneksi; default 2 di Vercel, 5 di lokal. |
| `DATA_NAMESPACE` | tidak | Kolom `namespace` pada setiap tabel; memisahkan data preview dan produksi di satu database. Default: `preview`/`production` mengikuti `VERCEL_ENV`, `dev` di lokal. |
| `SESSION_SECRET` | ya | String acak panjang untuk menandatangani cookie sesi. Menggantinya akan mengeluarkan semua pengguna. |
| `APP_PASSWORD` | ya saat bootstrap | Password akun `superadmin` pertama; hanya dipakai bila belum ada Superuser. |
| `UPSTASH_REDIS_REST_URL` | hanya mode `redis` | REST URL Upstash. |
| `UPSTASH_REDIS_REST_TOKEN` | hanya mode `redis` | REST token Upstash. |
| `REDIS_NAMESPACE` | tidak | Awalan key Redis (mode lama). Untuk setup baru gunakan `DATA_NAMESPACE`. |

## Backend penyimpanan

- `postgres` — target produksi. Skema di [`db/migrations/001_init.sql`](db/migrations/001_init.sql). Setiap tabel punya kolom `namespace`, RLS aktif, dan akses `anon`/`authenticated` dicabut supaya data tidak bisa dibaca lewat PostgREST. Aplikasi masuk lewat koneksi Postgres langsung, bukan Supabase JS client.
- `redis` — mode transisi Upstash dengan key lama `fiberstar:*`.
- `file` — hanya pengembangan lokal (`.data/*.json`). Filesystem serverless tidak persisten, jangan dipakai di produksi.

## Akun dan peran

Saat pertama dijalankan, aplikasi membuat area JAK1, akun `superadmin` dari `APP_PASSWORD`, dan daftar awal PIC serta City Leader berstatus belum aktif. Aktifkan akun dan atur password dari halaman **Akun**; pengguna wajib mengganti password saat login pertama.

| Peran | Cakupan |
| --- | --- |
| `SUPER_ADMIN` | Semua area; mengelola seluruh akun dan tim. |
| `LEADER_AREA` | Area yang ditugaskan; dapat mengelola akun di areanya. |
| `PIC_AREA` | Satu area; membuat dan mengubah tiket di areanya saja. |

Izin selalu diperiksa di server. Menyembunyikan tombol di UI hanya untuk kenyamanan, bukan pengamanan.

Login dan ganti password dibatasi 5 percobaan gagal per IP dalam 10 menit, dihitung pada backend yang aktif: tabel `login_attempts` (Postgres) atau key `fiberstar:login-fail:<ip>` (Redis). Untuk membuka blokir sebelum waktunya, jalankan di SQL Editor Supabase:

```sql
delete from login_attempts where ip = 'IP_TERBLOKIR';
```

## Migrasi data dari Upstash Redis

Hanya perlu bila data lama masih di Redis. [`scripts/migrate-redis-to-postgres.mjs`](scripts/migrate-redis-to-postgres.mjs) menyalin `areas`, `users`, `teams`, dan `incidents` tanpa menghapus sumbernya. Default **dry run**:

```bash
UPSTASH_REDIS_REST_URL=... UPSTASH_REDIS_REST_TOKEN=... \
DATABASE_URL=... SOURCE_NAMESPACE= TARGET_NAMESPACE=production \
node scripts/migrate-redis-to-postgres.mjs            # pratinjau

# tambahkan --apply untuk menulis; --force untuk menimpa baris yang berbeda
```

Skrip bersifat idempoten: baris identik dilewati, baris berbeda tidak ditimpa tanpa `--force`. Counter login tidak ikut dimigrasikan. Langkah cutover, verifikasi, dan rollback ada di [`docs/runbooks/supabase-cutover.md`](docs/runbooks/supabase-cutover.md).

## Pemecahan masalah

| Gejala | Sebab dan tindakan |
| --- | --- |
| `Database error: DATABASE_URL is not set` | `STORAGE_BACKEND=postgres` tetapi `DATABASE_URL` kosong. Isi variabelnya, lalu redeploy. |
| `relation "incidents" does not exist` | Migrasi SQL belum dijalankan di database tujuan. Jalankan `db/migrations/001_init.sql`. |
| `password authentication failed` / `too many connections` | Password di `DATABASE_URL` salah, atau memakai port `5432` langsung. Pakai connection pooler port `6543`. |
| Login selalu "Wrong username or password" | Cek akun di tabel `users` sudah `active`. Akun baru dari daftar awal memang belum aktif sampai diaktifkan Superuser. |
| Data lama tidak muncul setelah pindah | `DATA_NAMESPACE` berbeda dengan `TARGET_NAMESPACE` saat impor. Samakan nilainya. |
| Dashboard kosong padahal data ada | Tiket tanpa `area_id` yang bisa dipastikan tidak ditampilkan untuk akun PIC/Leader. Periksa `select id, tim, area_id from incidents where area_id is null;`. |

## Struktur kode

```text
app/
  (app)/              # halaman dashboard: tiket, tim, akun, pengaturan
  api/                # endpoint HTTP: login, me, users, areas, teams, incidents
  login/              # halaman masuk
components/dashboard/ # UI dashboard, modal, hook sinkronisasi, cache browser
lib/                  # aturan domain: parser, SLA, izin, auth, store, postgres
db/migrations/        # skema PostgreSQL
scripts/              # migrasi data dan smoke test
docs/                 # arsitektur dan runbook
```

CI di [`.github/workflows/ci.yml`](.github/workflows/ci.yml) menjalankan `npm run typecheck` dan `npm run build` pada setiap push dan pull request ke `main`. Peta folder dan alur data lengkap ada di [`docs/architecture.md`](docs/architecture.md); aturan perhitungan SLA dan KPI terpusat di `lib/sla.ts`.
