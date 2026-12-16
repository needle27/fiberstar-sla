# Runbook Cutover Storage: Upstash Redis -> Supabase PostgreSQL

Tujuan: memindahkan storage FiberStar SLA ke Supabase PostgreSQL (hanya database, tanpa Supabase Auth) dengan downtime tulis minimal dan rollback jelas.

## Ruang lingkup
- Aplikasi: Next.js App Router di Vercel.
- Data: `areas`, `users`, `teams`, `incidents` (+ `activity` JSONB), `login_attempts`.
- Tidak berubah: API, bentuk respons, UI, login username/password, cookie sesi, sync offline.
- Tidak termasuk: migrasi ke Supabase Auth, Realtime, perubahan polling.

## Pra-syarat
- Backup/snapshot tersedia untuk sumber Redis dan target Postgres.
- SQL migration `db/migrations/001_init.sql` sudah ditinjau.
- `DATABASE_URL` memakai **Supabase connection pooler** (disarankan untuk Vercel/serverless), disimpan sebagai secret server-only.
- `DATA_NAMESPACE` disiapkan untuk memisahkan data (`preview` / `production`).
- Jangan menjalankan pada DB produksi tanpa izin perubahan.

## Variabel lingkungan
- `STORAGE_BACKEND=postgres`
- `DATABASE_URL=...` (server-only; jangan `NEXT_PUBLIC_*`)
- `SESSION_SECRET=...` (tetap sama saat cutover agar cookie sesi valid)
- `APP_PASSWORD=...` (hanya dibutuhkan bila bootstrap superadmin belum ada)
- `DATA_NAMESPACE=production` (atau `preview`)

Mode transisi lama (jangan dipakai setelah cutover produksi):
- `STORAGE_BACKEND=redis` + `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`

## Langkah cutover

1. **Backup**
   - Export/snapshot data Redis namespace terkait.
   - Snapshot/backup database Supabase target.

2. **Siapkan schema (staging dulu)**
   - Jalankan `db/migrations/001_init.sql` pada database staging.
   - Verifikasi tabel ada dan RLS aktif (tabel tidak terbuka ke anon/authenticated PostgREST).

3. **Freeze write window**
   - Umumkan window singkat freeze tulis.
   - Minta user berhenti input/update tiket selama window (klien offline tetap bisa antre lokal; akan sync setelah window).
   - Pastikan tidak ada deploy/operasi tulis lain.

4. **Import final (dry-run lalu apply)**
   - Dry-run:
     ```bash
     SOURCE_NAMESPACE=<ns-sumber> TARGET_NAMESPACE=<ns-target> \
     UPSTASH_REDIS_REST_URL=... UPSTASH_REDIS_REST_TOKEN=... DATABASE_URL=... \
     node scripts/migrate-redis-to-postgres.mjs
     ```
   - Apply:
     ```bash
     SOURCE_NAMESPACE=<ns-sumber> TARGET_NAMESPACE=<ns-target> \
     UPSTASH_REDIS_REST_URL=... UPSTASH_REDIS_REST_TOKEN=... DATABASE_URL=... \
     node scripts/migrate-redis-to-postgres.mjs --apply
     ```
   - Script bersifat idempoten: row identik dilewati; row berbeda tidak ditimpa kecuali `--force` (butuh keputusan eksplisit).

5. **Verifikasi sebelum switch**
   - Cek jumlah row per tabel (areas/users/teams/incidents) di namespace target.
   - Cek sampel acak: user aktif, area, tiket terbaru, tiket arsip, riwayat activity.
   - Cek login attempt state tidak perlu dimigrasikan (counter Redis tidak diimpor; limiter mulai bersih).

6. **Ganti env aplikasi (staging/preview dulu)**
   - Set `STORAGE_BACKEND=postgres`.
   - Set `DATABASE_URL` (pooler) dan `DATA_NAMESPACE`.
   - Pertahankan `SESSION_SECRET` yang sama.
   - Redeploy environment.

7. **Smoke test pasca cutover**
   - Login superadmin, leader, PIC (username/password).
   - Sesi lama tetap valid (cookie lama masih diterima selama `SESSION_SECRET`/`sessionVersion` sama).
   - PIC hanya melihat/mengubah area sendiri; Leader sesuai area; Superuser semua.
   - Buat/update/hold/resume/resolve/archive tiket; pastikan audit actor tercatat.
   - Uji konflik versi: dua edit pada tiket/versi sama -> konflik.
   - Uji retry/offline: kirim ulang payload sama tidak menggandakan audit.
   - Uji rate limit login: 5 gagal dalam 10 menit/IP -> 429; sukses reset; error limiter -> 503.
   - Pantau log error aplikasi (tanpa secret).

8. **Buka write kembali**
   - Umumkan cutover selesai.
   - Pantau metrik Supabase dan error rate.

## Rollback
Gunakan jika smoke test gagal atau error rate tidak dapat diterima.

1. Set env kembali ke mode lama:
   - `STORAGE_BACKEND=redis`
   - Pulihkan `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` / namespace lama.
2. Redeploy.
3. Pertahankan `SESSION_SECRET` agar sesi tetap valid.
4. Jangan hapus data Postgres; jadikan bahan investigasi.
5. Catat insiden: waktu, gejala, query/log relevan (redacted), keputusan rollback.

## Metrik yang dipantau (Supabase)
- **DB size / disk**: pertumbuhan tabel `incidents`, `users`, `teams`, `areas`, `login_attempts`.
- **Compute / CPU / IO**: lonjakan saat pull dashboard, login, dan upsert tiket.
- **Connections**: jumlah koneksi aktif; pastikan pooler dipakai di Vercel.
- **Egress**: respons API/list tiket; pastikan list tidak mengirim `rawText`.
- **Query latency/error**: timeout, connection errors, deadlock/conflict.

## Query per refresh dashboard (jalur polling/sync)
`GET /api/incidents` (dipanggil saat load, visibility visible, online, interval 15 detik saat tab visible, dan setelah sync antrean):
1. Auth/session lookup: 1 query user by id (`users` by namespace+id).
2. Areas scope: 1 query `areas` by namespace (+ area scope).
3. Teams scope: 1 query `teams` by namespace (+ area scope).
4. Incidents scope: 1 query `incidents` by namespace (+ area scope), ordered by `opened_at desc`, `raw_text` dibuang sebelum respons.

Total normal: **4 query** per refresh (tanpa full scan lintas area untuk PIC/Leader; Superuser tetap scoped ke namespace). Tidak ada Realtime subscription.

Mutasi tiket (`POST /api/incidents`): baca teams/areas + transaksi `SELECT ... FOR UPDATE` untuk baris tiket yang di-upsert + insert/update audit-aware; konflik versi tidak menambah audit.
