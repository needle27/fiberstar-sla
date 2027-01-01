# Runbook Migrasi Area: JAK1 + JAK2 -> Jakarta Raya (JKT)

Tujuan: menyatukan dua area lama `jak1` (JAK1) dan `jak2` (JAK2) menjadi **satu area `jkt` (kode `JKT`, nama `Jakarta Raya`)** di Supabase PostgreSQL, tanpa kehilangan tiket, tim, maupun akun.

## Ruang lingkup

| Objek | Perubahan |
| --- | --- |
| `areas` | Baris `jak1`, `jak2` dihapus; dibuat/diperbarui baris `jkt` (`JKT` / `Jakarta Raya`) |
| `incidents.area_id` | `jak1` atau `jak2` -> `jkt` |
| `teams.area_id` | `jak1` atau `jak2` -> `jkt` (catatan: di kode aplikasi tim bersifat global, kolom ini hanya untuk integritas FK) |
| `users.area_ids` | Setiap `jak1`/`jak2` -> `jkt`, lalu di-dedup (mis. `["jak1","jak2"]` -> `["jkt"]`, `["jak1","pusat"]` -> `["jkt","pusat"]`) |
| Kode tim (`teams.code`, `incidents.tim`) | **Tidak diubah** (`JK1-*`, `JK2-*`, dll. tetap apa adanya) |
| Teks bebas tiket (judul, catatan, `raw_text`, activity) | **Tidak diubah** |
| Username, password, cookie sesi, API | **Tidak diubah** |

> **Penting:** setelah merge, tidak lagi bisa membedakan baris mana yang berasal dari JAK1 atau JAK2. Karena itu rollback harus memakai backup/PITR, bukan query balik.

## Pra-syarat

- Akses **Supabase Dashboard -> SQL Editor** (atau `psql` dengan role owner) untuk database **staging/preview** dan **production**.
- Backup / Point-in-Time Recovery (PITR) terbaru sudah tersedia.
- Migrasi dasar `db/migrations/001_init.sql` (dan `002_incident_ticket_idx.sql`) sudah terpasang.
- `STORAGE_BACKEND=postgres`, `DATABASE_URL` memakai **connection pooler port `6543`**, `DATA_NAMESPACE=production` (untuk produksi) atau `preview`.
- Deploy kode aplikasi terbaru (yang berisi `db/migrations/003_merge_jak1_jak2_to_jakarta_raya.sql` dan perubahan `lib/store.ts`) sudah siap di Vercel.

## Langkah 1 — Backup & freeze singkat

1. Di Supabase Dashboard: **Project Settings -> Database -> Backups**, pastikan backup/PITR aktif. Bila belum, ambil dump manual:
   ```bash
   pg_dump "$DATABASE_URL" --no-owner --no-privileges -f backup-sebelum-jakarta-raya.sql
   ```
   (`DATABASE_URL` memakai pooler `6543` bisa dipakai untuk query biasa; untuk `pg_dump` besar lebih stabil memakai direct connection `5432` dari jaringan yang diizinkan.)
2. Umumkan window freeze tulis singkat (5–10 menit) agar tidak ada tiket baru/perubahan saat migrasi. Klien yang offline tetap menyimpan perubahan di antrean lokal dan akan sync setelah window.

## Langkah 2 — Pre-flight (jalankan di SQL Editor, staging dulu)

Ganti `'production'` dengan `'preview'` bila menguji staging.

```sql
-- A. Distribusi data per namespace (pastikan namespace yang akan dimigrasi)
select namespace, count(*) as incidents
from incidents
group by namespace order by namespace;

-- B. Area yang ada saat ini
select namespace, id, code, name, active
from areas
order by namespace, id;

-- C. Berapa baris yang akan berpindah
select namespace,
       count(*) filter (where area_id in ('jak1','jak2')) as incidents_legacy,
       count(*) filter (where area_id = 'jkt') as incidents_jkt
from incidents
group by namespace order by namespace;

select namespace,
       count(*) filter (where area_id in ('jak1','jak2')) as teams_legacy
from teams
group by namespace order by namespace;

select namespace,
       count(*) filter (where area_ids ? 'jak1' or area_ids ? 'jak2') as users_legacy
from users
group by namespace order by namespace;

-- D. Contoh akun yang cakupan areanya akan berubah
select namespace, username, name, role, area_ids
from users
where area_ids ? 'jak1' or area_ids ? 'jak2'
order by namespace, username;

-- E. Cek apakah kode "JKT" sudah dipakai area lain (bentrok unique index areas_namespace_code_idx)
select namespace, id, code, name
from areas
where lower(code) = 'jkt' and id <> 'jkt';
```

Catatan hasil pre-flight:
- Bila query **E** mengembalikan baris dengan `id <> 'jkt'`, **jangan jalankan migrasi dulu** — putuskan area mana yang dipertahankan / ubah kode area tersebut terlebih dahulu.
- Simpan angka dari query C & D untuk dibandingkan dengan verifikasi pasca-migrasi.

## Langkah 3 — Jalankan migrasi (staging -> production)

Buka **Supabase Dashboard -> SQL Editor**, pilih database tujuan, tempel seluruh isi [`db/migrations/003_merge_jak1_jak2_to_jakarta_raya.sql`](../../db/migrations/003_merge_jak1_jak2_to_jakarta_raya.sql), lalu klik **Run**.

Atau lewat `psql`:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/migrations/003_merge_jak1_jak2_to_jakarta_raya.sql
```

Apa yang dilakukan skrip (idempoten, aman diulang):
1. `insert ... on conflict do update` memastikan `jkt` (`JKT`, `Jakarta Raya`, `active=true`) ada untuk setiap namespace yang punya `jak1`/`jak2`.
2. `update incidents set area_id='jkt' where area_id in ('jak1','jak2')`.
3. `update teams set area_id='jkt' where area_id in ('jak1','jak2')` — **dilakukan sebelum** penghapusan area agar FK `teams(namespace, area_id)` tidak melanggar.
4. `update users` meremap `area_ids` JSONB: `jak1`/`jak2` -> `jkt`, dedup, mempertahankan area lain.
5. `delete from areas where id in ('jak1','jak2')`.

> Skrip berlaku untuk **semua namespace** dalam database yang memiliki `jak1`/`jak2`. Bila staging dan production berada di project Supabase yang berbeda, jalankan masing-masing. Bila satu database dipakai bersama untuk `preview` dan `production` (dipisahkan `DATA_NAMESPACE`), migrasi akan menyatukan keduanya — sesuaikan `where namespace = '...'` bila ingin hanya satu namespace.

**Catatan auto-migrasi aplikasi:** `ensureBootstrapUsers()` di `lib/store.ts` juga otomatis melakukan remap yang sama pada request pertama setelah deploy. Menjalankan SQL secara eksplisit tetap disarankan agar perubahan data terjadi di window yang terkontrol, bukan saat user pertama login.

## Langkah 4 — Verifikasi pasca-migrasi

```sql
-- A. Hanya ada satu area Jakarta Raya, tidak ada lagi jak1/jak2
select namespace, id, code, name, active
from areas
order by namespace, id;

-- B. Tidak ada referensi legacy yang tertinggal
select 'incidents' as t, namespace, count(*) from incidents where area_id in ('jak1','jak2') group by namespace
union all
select 'teams', namespace, count(*) from teams where area_id in ('jak1','jak2') group by namespace
union all
select 'users', namespace, count(*) from users where area_ids ? 'jak1' or area_ids ? 'jak2' group by namespace;
-- Semua count harus 0

-- C. Jumlah tiket tidak berubah (bandingkan dengan angka pre-flight)
select namespace,
       count(*) as total,
       count(*) filter (where area_id = 'jkt') as jkt,
       count(*) filter (where area_id is null) as tanpa_area
from incidents
group by namespace order by namespace;

-- D. Cakupan akun setelah merge
select namespace, username, name, role, area_ids
from users
where 'jkt' = any(area_ids::text[])
order by namespace, username;

-- E. Integritas FK tim -> area
select t.namespace, t.id, t.code, t.area_id
from teams t
left join areas a on a.namespace = t.namespace and a.id = t.area_id
where t.area_id is not null and a.id is null;
-- Harus 0 baris
```

## Langkah 5 — Deploy aplikasi & uji end-to-end

1. Deploy commit terbaru ke **Preview** dulu; pastikan `DATA_NAMESPACE=preview`, `STORAGE_BACKEND=postgres`, `DATABASE_URL` mengarah ke DB staging.
2. Uji di preview:
   - Login `superadmin`, cek **Pengaturan** -> cakupan area tidak lagi menampilkan `JAK1`/`JAK2`.
   - Halaman **Pengguna** -> grup tampil sebagai **PIC Jakarta Raya**; PIC lama JAK1 maupun JAK2 sama-sama masuk ke `jkt`.
   - Login sebagai salah satu PIC lama (mis. `randi` dari JAK1 dan `wahidin` dari JAK2): keduanya kini melihat tiket `jkt` yang sama; tambah tiket baru tersimpan dengan area `jkt`.
   - Login sebagai Leader (`zaenal.arifin` / `aby.munir`): cakupan `jkt`, bisa mengedit tiket bekas JAK1 dan JAK2.
   - Cek **Dashboard**, **Tiket**, **Tim**, rekap WA, dan ekspor CSV.
3. Setelah preview OK, deploy ke **Production** (`DATA_NAMESPACE=production`).
4. Minta user melakukan **hard refresh / clear cache** bila masih melihat label lama (PWA/service worker menyimpan shell lama; `public/sw.js` sudah diperbarui ke cache `trident-jkt-shell-v2`).

## Rollback

Karena `jak1` dan `jak2` sudah digabung menjadi satu nilai, **rollback dengan query inverse tidak dapat mengembalikan pembagian aslinya**. Gunakan salah satu:

- **Supabase PITR**: **Database -> Backups -> Point in Time -> Restore** ke timestamp sebelum window migrasi, lalu arahkan `DATABASE_URL` ke DB hasil restore (atau restore ke database sementara lalu tarik data yang terdampak).
- **Dump manual**: restore `backup-sebelum-jakarta-raya.sql` ke database sementara, lalu salin kembali tabel `areas`, `users`, `teams`, `incidents` untuk namespace terkait.
- Setelah rollback data, deploy ulang versi aplikasi sebelum commit Jakarta Raya agar bootstrap tidak langsung meng-remap lagi ke `jkt`.

## Troubleshooting

| Gejala | Penyebab / Tindakan |
| --- | --- |
| `duplicate key value violates unique constraint "areas_namespace_code_idx"` | Sudah ada area lain berkode `JKT` (query pre-flight E). Ubah kode area tersebut sebelum migrasi. |
| `insert or update on table "teams" violates foreign key constraint` | Skrip dijalankan versi lama yang menghapus `jak1`/`jak2` sebelum `teams` di-remap. Pastikan memakai `003_merge_jak1_jak2_to_jakarta_raya.sql` terbaru (urutan: remap dulu, hapus terakhir). |
| PIC tidak melihat tiket lama | Cek `users.area_ids` sudah berisi `jkt` dan `incidents.area_id` sudah `jkt` (query verifikasi B/C). |
| Label `JAK1`/`JAK2` masih muncul di UI | Cache PWA/browser; hard refresh atau uninstall/reinstall PWA. Bila masih muncul di **teks catatan/judul tiket**, itu memang data historis yang tidak diubah. |
| Session pengguna terputus | Tidak terjadi karena `SESSION_SECRET` dan `password_hash` tidak berubah. Bila tetap logout, cek `SESSION_SECRET` di Vercel tidak terganti saat deploy. |

## Checklist

- [ ] Backup / PITR tersedia
- [ ] Pre-flight A–E dijalankan di staging, hasil dicatat
- [ ] `003_merge_jak1_jak2_to_jakarta_raya.sql` dijalankan di staging, verifikasi A–E lolos
- [ ] Uji end-to-end preview (superadmin, PIC eks-JAK1, PIC eks-JAK2, Leader)
- [ ] Window freeze tulis production
- [ ] `003_merge_jak1_jak2_to_jakarta_raya.sql` dijalankan di production, verifikasi A–E lolos
- [ ] Deploy production, uji singkat dengan 2 akun PIC + 1 tiket baru
- [ ] Window freeze ditutup, umumkan ke tim lapangan
