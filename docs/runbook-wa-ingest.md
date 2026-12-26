# Runbook: Ingest otomatis WhatsApp & penggabungan area

Berlaku untuk branch `feat/wa-ingest-jak1-merge` (v1.4.0). **Produksi tetap memakai `main` sampai 1 Januari 2027**; semua uji dilakukan di Vercel Preview dengan `DATA_NAMESPACE=preview`.

Keputusan operasional:
- **Preview di-seed ulang bersih dengan JAK1 saja** (tanpa JAK2); skrip migrasi JAK2 → JAK1 dipakai saat cutover produksi atau bila ada data lama yang perlu digabung.
- **Collector berjalan di Mac/laptop yang selalu menyala**. Pastikan mesin tidak tidur (`caffeinate -dims` / pengaturan Sleep) dan proses dijalankan ulang otomatis (mis. `launchd`). Karena collector bind ke `127.0.0.1`, ekspos `/status` dan `/sync` lewat tunnel HTTPS (dengan `WA_COLLECTOR_TOKEN`) agar Vercel dapat menjangkau `WA_COLLECTOR_URL`.

## Target

- Grup: `CLUSTER 1 ( JKT ) MS QUANTUM`
- Pengirim yang dipantau: `0819-5972-0275` (`6281959720275@s.whatsapp.net`). Pesan anggota lain di grup diabaikan.
- Area tujuan: `jak1` (JAK2 dihapus; PIC Area & Leader satu cakupan).
- Modal **Tambah tiket manual (cadangan)** tetap aktif sebagai fallback.

## Arsitektur

`collector (Node + Baileys, proses always-on di luar Vercel)` → baca pesan grup → filter `key.participant` (+ pemetaan `@lid`) → gabungkan potongan pesan per tiket → `parseAll` (`lib/parser.ts`) → `POST /api/ingest/whatsapp` (Bearer token) → `mergeIngestServer` (`lib/ingest.ts`) → `upsertIncidentsChecked` (`lib/store.ts`) → Postgres.

Collector **tidak diberi kredensial database**. Sesi WhatsApp disimpan terenkripsi (AES-256-GCM) di `services/wa-ingest/state/` yang masuk `.gitignore`. Kutipan pesan orang lain (`quotedMessage`) tidak ikut diparsing. Tidak ada balasan otomatis ke WhatsApp.

Pesan otomatis **tidak menimpa** perubahan manual: `tim`, `pic`, `status`, `isResolved`, `resolvedAt`, `restoredAt`, `isPaused`, `pausedSeconds`, `pauseStartedAt`, `holdReason`, `holdHistory`, `notes`, `areaId`, dan `openedAt` yang sudah ditetapkan. Yang ditambahkan adalah tiket baru, field deskriptif yang masih kosong, serta baris `actionItems` / `complaints` yang belum ada. Penutupan tiket (`Done`) dan `Hold` tetap dilakukan dari aplikasi.

## 1. Environment Vercel Preview

Set pada **Preview** (jangan di Production sebelum 1 Jan 2027):

```text
STORAGE_BACKEND=postgres
DATABASE_URL=<connection pooler Supabase, server-only>
DATA_NAMESPACE=preview
SESSION_SECRET=<acak panjang>
APP_PASSWORD=<password awal khusus preview>
WA_INGEST_TOKEN=<acak panjang>
WA_GROUP_JID=<JID grup ...@g.us setelah resolusi pertama>
WA_ALLOWED_SENDER=0819-5972-0275
WA_AREA_ID=jak1
WA_COLLECTOR_URL=<URL collector yang dapat dijangkau server Vercel>
WA_COLLECTOR_TOKEN=<acak panjang untuk /sync>
```

Tanpa `WA_INGEST_TOKEN` dan `WA_GROUP_JID`, endpoint `/api/ingest/whatsapp` mengembalikan 404 (nonaktif). Token dibandingkan dengan `timingSafeEqual`.

## 2. Menjalankan collector

```bash
cd services/wa-ingest
npm install
cp .env.example .env   # isi variabel di bawah, jangan commit
npm run dry-run        # default: tidak mengirim ke API
```

Variabel collector:

| Variabel | Keterangan |
| --- | --- |
| `WA_STATE_KEY` | Kunci enkripsi sesi WA (wajib, minimal 8 karakter; turunan kunci memakai scrypt) |
| `WA_GROUP_NAME` | Default `CLUSTER 1 ( JKT ) MS QUANTUM` |
| `WA_ALLOWED_SENDER` | Default `0819-5972-0275` |
| `WA_AREA_ID` | Default `jak1` |
| `WA_API_BASE` | URL aplikasi (mis. `https://<preview>.vercel.app`), wajib untuk `--live` |
| `WA_INGEST_TOKEN` | Sama dengan token di Vercel Preview |
| `WA_COLLECTOR_TOKEN` | Token untuk `POST /sync`, wajib bila `/sync` dipakai |
| `WA_COLLECTOR_URL` | Dipakai server Next.js untuk menjangkau collector; harus dapat diakses dari host aplikasi (bukan `127.0.0.1` bila aplikasi di Vercel) |
| `WA_STATE_DIR` | Default `./state` (gitignore) |
| `WA_STATUS_PORT` | Default `4010`, bind `127.0.0.1` |
| `WA_BACKFILL_DAYS` | Batas umur pesan riwayat yang diproses (default 7 hari) |
| `WA_GROUP_WINDOW_MIN` | Jendela penggabungan pesan per tiket (default 5 menit) |

1. Jalankan `npm run dry-run`, buka `http://127.0.0.1:4010/qr` di mesin collector, scan QR dengan akun WhatsApp yang menjadi anggota grup.
2. Saat tersambung, collector mencari grup berdasarkan nama, menyimpan `groupJid` di `state/config.json`, dan menampilkannya di `GET /status`. Salin JID itu ke `WA_GROUP_JID` di Vercel Preview lalu redeploy.
3. Periksa ringkasan `[dry-run]` untuk 10–20 pesan asli dari nomor yang ditentukan. Pastikan tidak ada tiket dari pengirim lain dan hasil parse sesuai format lama.
4. Setelah valid, jalankan mode live sebagai service (`systemd` atau Docker), mis. `npx tsx index.mjs --live`.

Endpoint lokal collector: `GET /qr` (halaman scan), `GET /status` (status tanpa secret), `POST /sync` (dengan header `x-collector-token`). Karena collector bind di `127.0.0.1`, untuk panel status/sinkron dari aplikasi Vercel perlu reverse proxy atau tunnel HTTPS yang hanya meneruskan `/status` dan `/sync` (dilindungi `WA_COLLECTOR_TOKEN`), atau menjalankan aplikasi pada host yang sama. Di aplikasi, panel **Pengaturan → Sumber tiket WhatsApp** (Leader/Superuser) menampilkan status dan tombol **Sinkron sekarang** lewat `/api/wa/status` & `/api/wa/sync` yang diamankan sesi.

## 3. Migrasi JAK2 → JAK1

Skrip tidak menjalankan DDL/SQL Supabase, default **dry-run**, dan hanya menulis bila `--apply` diberikan:

```bash
node scripts/merge-jak2-into-jak1.mjs --namespace preview            # dry-run
node scripts/merge-jak2-into-jak1.mjs --namespace preview --apply    # terapkan di preview
# opsional: --deactivate-area untuk menonaktifkan baris areas jak2 (tidak menghapus)
```

Yang dipindah: `incidents.area_id`, `teams.area_id`, `users.area_ids`. Bila kode tim sama ada di JAK1 dan JAK2, baris dengan `updated_at` terbaru dipertahankan, field `name`/`members` yang kosong dilengkapi, dan baris duplikat dihapus. Skrip idempoten dan mencetak hanya jumlah baris (tanpa data sensitif).

## 4. Verifikasi preview

- `npm run typecheck` dan `npm run build` lulus.
- Setelah migrasi preview: tidak ada `jak2` pada tiket/tim/akun; login PIC & Leader melihat data yang sama; `POST /api/incidents` tetap mengembalikan 400/401/403/409 seperti sebelumnya.
- Kirim pesan uji dari nomor yang diizinkan dan dari nomor lain: hanya yang pertama masuk.
- Uji idempotensi: kirim paket yang sama dua kali → tidak ada `actionItems` dobel, `version` tidak bertambah bila tak ada perubahan.
- Uji konflik manual: pasang `Hold` / ubah `PIC` / `Tim` / `Done`, lalu ingest pesan lanjutan → perubahan manual tetap utuh.
- Cek dashboard, KPI, kolom Kendala, kartu bottleneck, drawer RFO/stage/hold pada 15–20 tiket nyata.

## 5. Cutover produksi (1 Januari 2027)

1. Ambil backup/snapshot database produksi.
2. Terapkan perubahan kode ke `main` dan deploy Production.
3. Jalankan skrip migrasi dengan `--namespace production` (dry-run dulu, lalu `--apply` setelah hasilnya diperiksa).
4. Set env produksi: `WA_INGEST_TOKEN`, `WA_GROUP_JID`, `WA_ALLOWED_SENDER`, `WA_AREA_ID=jak1`, `WA_COLLECTOR_URL`, `WA_COLLECTOR_TOKEN`.
5. Arahkan collector ke `WA_API_BASE` produksi + token produksi, jalankan `--live`, verifikasi satu pesan uji dan tampilan dashboard.

## Rollback

Matikan proses collector atau hapus `WA_INGEST_TOKEN` / `WA_GROUP_JID` pada environment yang bermasalah → endpoint ingest kembali 404 dan aplikasi tetap bisa memakai modal copas manual. Sebelum 1 Jan 2027 data produksi tidak tersentuh. Setelah cutover, pemulihan data produksi memakai snapshot yang diambil pada langkah 5.1.
