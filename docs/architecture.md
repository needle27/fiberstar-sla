# Struktur Kode

## Prinsip

- `app/` menangani routing Next.js dan API HTTP.
- `components/dashboard/` berisi UI dan alur browser khusus dashboard.
- `lib/` berisi aturan domain, parsing tiket, SLA, izin, autentikasi, dan akses penyimpanan.
- Satu modul sebaiknya punya satu tanggung jawab; hindari memindahkan aturan bisnis ke JSX.
- API memvalidasi identitas, role, area, dan payload di server. Penyembunyian tombol di UI hanya untuk pengalaman pengguna.

## Peta Folder

```text
app/
  api/                 # endpoint HTTP: login, user, area, tiket, tim
  login/               # halaman login
  page.tsx             # gerbang sesi dan entry dashboard
components/
  dashboard/
    Dashboard.tsx      # orkestrasi state, sinkronisasi, aksi dashboard
    FilterBreakdown.tsx
    KpiPanels.tsx      # ringkasan KPI dan peringkat tim
    TicketViews.tsx    # tampilan kartu, daftar ringkas, detail tiket
    alerts.ts          # suara/notifikasi pengingat SLA
    storage.ts         # cache browser dan antrean offline per user
    useLiveNow.ts      # ticker countdown bersama untuk kartu tiket
    useDashboardSync.ts # pull, retry queue, status online, dan cache per user
    modals/            # form tiket, tim, user, dan pengaturan
lib/
  parser.ts            # parsing pesan tiket
  sla.ts               # hitung SLA, filter, KPI, CSV
  filters.ts           # daftar filter tunggal
  permissions.ts       # aturan role untuk UI
  auth.ts              # sesi bertanda tangan dan validasi user aktif
  users.ts             # normalisasi/password user
  store.ts             # repositori Redis / file development
  redis.ts             # koneksi dan namespace environment Redis
```

## Alur Data

1. `app/page.tsx` memeriksa sesi sebelum menampilkan dashboard.
2. `components/dashboard/Dashboard.tsx` mengambil user, area, tiket, dan tim; state layar berada di sini.
3. API route memeriksa sesi terbaru, permission, dan cakupan area sebelum memanggil `lib/store.ts`.
4. `lib/sla.ts` menjadi sumber aturan perhitungan SLA/KPI; komponen hanya menampilkan hasilnya.
5. Cache dan antrean offline disimpan per user agar akun berbeda pada perangkat yang sama tidak berbagi antrean.
6. `useDashboardSync` mengatur satu siklus tarik/sinkronisasi dan menghindari penulisan ke state dari komponen presentasi.

## Batas Refactor Berikutnya

Dashboard sudah dipisah menjadi komponen tiket, KPI, modal, penyimpanan browser, alert, dan hook sinkronisasi. `Dashboard.tsx` sekarang fokus pada state layar dan aksi bisnis; aturan SLA tetap berada di `lib/sla.ts`.
