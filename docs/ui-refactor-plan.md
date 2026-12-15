# Plan perbaikan UI — FiberStar SLA

Status: rancangan. Belum ada kode yang diubah untuk fase 1 ke atas.
Fase 0 (bentrok kelas `.alert`) sudah dikerjakan, belum di-commit.

## Prinsip yang dipakai

1. Satu sumber kebenaran untuk setiap daftar: filter, warna status, dan label.
2. Kelas CSS diberi awalan per komponen (`bd-`, `sheet-`, `ticket-`, `nav-`, `kpi-`), tidak ada nama umum seperti `.alert` atau `.badge` tanpa awalan.
3. Mode gelap hanya mengganti variabel warna, bukan menyalin aturan per selector.
4. Komponen kecil, satu berkas satu tanggung jawab.
5. Setiap fase diakhiri dengan pemeriksaan yang bisa dijalankan otomatis (typecheck, build, skrip kelas), lalu commit terpisah.

## Fase 0 — Perbaiki bentrok kelas (selesai, belum commit)

Masalah: `.alert` dipakai dialog Sign out dan penanda angka filter, sehingga angka 7 jadi kapsul putih.

- Dialog pindah ke `.alert-sheet`, penanda angka jadi `.bd-alert`.
- Berkas: app/globals.css, components/Dashboard.tsx.
- Cek: tekan Sign out, angka 7 di filter tampil kecil dan merah.

## Fase 1 — Satu sumber kebenaran untuk filter

Tujuan: menambah satu filter cukup mengubah satu berkas.

1. Buat `lib/filters.ts`:
   - `FILTER_SPECS: { key: Filter; label: string; tone: string; alert?: boolean }[]`.
   - `FILTER_KEYS` dan `filterLabel(key)`.
2. `lib/sla.ts`:
   - `counts()` mengulang `FILTER_SPECS`, bukan objek literal.
   - Pisahkan hitungan yang tumpang tindih: `active`, `overdue`, `late`, `resolved`, `archived`, `critical` dihitung dari satu tiket, jadi tambahkan `groups()` yang mengembalikan kelompok tidak tumpang tindih untuk keperluan porsi.
3. `components/Dashboard.tsx` memakai `FILTER_SPECS`, bukan `FILTERS` lokal.
4. Berkas: lib/filters.ts (baru), lib/sla.ts, components/Dashboard.tsx.
5. Cek: label dan angka sama seperti sekarang; tambah satu filter sementara, pastikan muncul di UI tanpa mengubah Dashboard.
6. Risiko rendah; tidak mengubah tampilan.

## Fase 2 — Komponen FilterBreakdown

Tujuan: tampilan filter tidak lagi di dalam Dashboard.

1. Buat `components/FilterBreakdown.tsx`:
   - Props: `specs`, `counts`, `groups`, `active`, `onSelect`.
   - Kartu berisi titik warna, label, angka, dan garis porsi dari `groups` (tidak tumpang tindih).
   - Tombol aksesibel: `aria-pressed`, label lengkap untuk pembaca layar.
2. `Dashboard.tsx` memanggil komponen ini.
3. CSS: pindahkan blok `.bd-*` ke bagian "FilterBreakdown" di app/globals.css.
4. Cek: pilih tiap filter, daftar ikut berubah; angka dan porsi masuk akal.
5. Risiko sedang: satu-satunya fase yang mengubah tampilan filter.

## Fase 3 — Pecah Dashboard

Tujuan: `Dashboard.tsx` dari 2.000 baris menjadi sekitar 700–900 baris.

1. `components/modals/HoldModal.tsx`
2. `components/modals/EditModal.tsx`
3. `components/modals/TeamsModal.tsx`
4. `components/modals/SignOutModal.tsx`
5. `components/modals/SettingsModal.tsx`
6. `components/TicketCard.tsx`, `components/TicketRow.tsx`, `components/TicketDetail.tsx`
7. `components/KpiPanel.tsx`, `components/Leaderboard.tsx`
8. Berkas: banyak berkas baru, Dashboard.tsx, app/globals.css.
9. Cek: semua tombol dan modal masih berfungsi, tidak ada state yang hilang.
10. Risiko sedang: perpindahan kode tanpa logika baru; dikerjakan per komponen, commit kecil.

## Fase 4 — Token warna dan mode gelap

Tujuan: mode gelap hanya mengganti variabel.

1. Daftar semua warna tetap di CSS; pindahkan ke variabel `--*`.
2. Hapus aturan `:root[data-theme="dark"] <selector>` yang hanya mengganti warna; sisakan yang benar-benar perlu (mis. bayangan).
3. Tambah token status: `--tone-ok`, `--tone-warn`, `--tone-crit`, `--tone-over`, `--tone-hold`, `--tone-done`.
4. Berkas: app/globals.css.
5. Cek: mode terang dan gelap dengan satu kali ganti tema, tidak ada elemen yang tetap putih.
6. Risiko sedang, karena menyentuh seluruh tampilan.

## Fase 5 — Kebersihan CSS

1. Hapus aturan mati: `.res-badge`, `.team-sub`, `.kpi-sub`, `.brand-sub`, sisa `.tabs`/`.tab`, dan selector yang tidak dipakai.
2. Kelompokkan CSS per komponen dengan komentar pembatas dan urutan yang sama dengan struktur komponen.
3. Pastikan tidak ada dua definisi untuk selector yang sama.
4. Berkas: app/globals.css.
5. Cek: skrip kelas di fase 6 melaporkan nol kelas mati.

## Fase 6 — Pemeriksaan otomatis tanpa dependensi baru

1. `scripts/check-classes.mjs`:
   - Baca semua `*.css` dan `*.tsx`.
   - Laporkan kelas CSS yang tidak dipakai di TSX, dan kelas TSX yang tidak ada di CSS.
   - Keluar dengan kode 1 bila ada temuan.
2. `.github/workflows/ci.yml`: tambahkan langkah `node scripts/check-classes.mjs` setelah typecheck.
3. `scripts/check-filters.mjs` (opsional): uji `counts()` dan `groups()` dengan data contoh, memastikan jumlah kelompok sama dengan total tiket.
4. Berkas: scripts/check-classes.mjs (baru), .github/workflows/ci.yml, scripts/check-filters.mjs (baru, opsional).
5. Cek: jalankan lokal, pastikan menangkap kelas mati dan bentrok nama.
6. Risiko rendah, tidak menyentuh aplikasi.

## Fase 7 — Verifikasi dan rilis

1. `npm run typecheck`, `npm run build`, `node scripts/check-classes.mjs`.
2. Deploy Vercel, lalu cek di iPhone: mode terang, mode gelap, filter, Sign out, Settings, tiket Done lewat SLA.
3. Catat hasil di README bagian "Catatan rilis".
4. Risiko rendah.

## Yang sengaja tidak dikerjakan

- Menambah uji komponen React dengan Vitest dan Testing Library: butuh dependensi baru. Skrip kelas di fase 6 sudah menangkap kesalahan seperti fase 0.
- Mengubah struktur data tiket atau tim: di luar lingkup perbaikan UI.

## Urutan yang disarankan

Fase 0 commit, lalu 1, 2, 3, 6, 4, 5, dan 7. Fase 6 didahulukan sebelum 4–5 agar kebersihan CSS punya alat ukur.
