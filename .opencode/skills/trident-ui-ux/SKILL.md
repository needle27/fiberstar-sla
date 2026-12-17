---
name: trident-ui-ux
description: Standar desain enterprise Swiss Precision NOC untuk TRIDENT JKT (terinspirasi Linear, PagerDuty, Vercel). Mengatur palet warna semantik dark/light, arsitektur 4 halaman penuh, tampilan operasional padat tanpa card-itus, tipografi tabular, UX mobile native-grade, serta higiene form, modal, dan error state.
---

# TRIDENT JKT — Enterprise Swiss NOC UI/UX Standard

## 1. Filosofi & Karakter Visual
- **Instrumen presisi, bukan template AI:** Hindari *card-itus* (kotak rounded bertumpuk di dalam kotak). Bangun struktur dengan garis pemisah `1px` (*hairline*), spasi terukur (skala `4px`/`8px`), sudut tajam profesional (`4px–6px`), dan tipografi tegas.
- **Tenang pada kondisi normal, tajam pada kondisi kritis:** Warna kuat hanya muncul untuk insiden **aktif** yang butuh tindakan segera.

## 2. Acuan Warna (Design Tokens — Wajib Dipatuhi)
- **Dark Mode:**
  - Canvas: `#090A0C` | Surface: `#111317` | Hover: `#181B21`
  - Border subtle: `#232730` | Border focus: `#2F3542`
  - Text primary: `#F1F3F5` | Text secondary: `#9AA3B2` | Text muted (`DONE`/arsip): `#646E80`
- **Light Mode:**
  - Canvas: `#F7F7F5` | Surface: `#FFFFFF` | Hover: `#F0F1EE`
  - Border subtle: `#E2E4E9` | Border focus: `#CBD0D8`
  - Text primary: `#111318` | Text secondary: `#4B5563` | Text muted (`DONE`/arsip): `#8A94A6`
- **Semantik Ketat:**
  - Primary CTA (Signal Teal): `#14B8A6` (dark) / `#0F766E` (light).
  - Critical (Merah `#EF4444` dark / `#DC2626` light, tint `rgba(239,68,68,0.10)`): **HANYA** untuk tiket **AKTIF** yang lewat SLA. DILARANG memakai merah menyala pada tiket `DONE` atau `ARSIP`.
  - Warning (Amber `#F59E0B` dark / `#D97706` light): tiket aktif `≤ 1 jam`, status `Ditahan`, akun `Pending`.
  - Success (`#22C55E` dark / `#15803D` light): indikator `Tersinkron` dan target SLA tercapai.
  - Completed (`DONE` / `ARSIP`): timer wajib memakai warna *muted* (`#646E80` / `#8A94A6`); jika terlambat, cukup badge teks kecil subtil tanpa blok merah menyala.
  - **Dilarang:** warna ungu/violet untuk status SLA, gradient dekoratif, dan efek glow neon.

## 3. Tipografi & Angka
- Wajib gunakan `font-variant-numeric: tabular-nums` dan font monospace untuk semua timer SLA, nomor tiket, MTTR, dan angka KPI.
- Kontras teks sekunder minimal memenuhi WCAG AA di dark maupun light mode.

## 4. Arsitektur 4 Halaman Penuh (Bukan 1 Halaman + Popup)
Pisahkan navigasi menjadi 4 halaman/view penuh yang jelas (tanpa duplikasi tombol `Akun` di topbar atau di dalam Pengaturan):
1. **Tiket (Beranda `/`):** Fokus operasional harian — 1 *telemetry strip* KPI tipis di atas + 1 baris filter status horizontal + daftar tiket langsung terlihat *above the fold*.
2. **Tim (`/teams` atau view Tim):** Halaman penuh dengan 2 tab: **Peringkat & SLA Tim** (default menyembunyikan tim `0 tiket` dengan toggle eksplisit `"Tampilkan tim tanpa tiket"`) dan **Kelola Tim** (daftar 35+ tim dengan search, filter area, serta aksi nonaktifkan/rapikan tim duplikat).
3. **Akun (`/users` atau view Akun — khusus Superuser/Leader):** Halaman penuh kelola akun dengan filter `Semua`/`Pending`/`Aktif`, filter area, dan search. Hanya aksi *Tambah akun* & *Atur/Reset password* yang memakai modal kecil.
4. **Pengaturan (`/settings` atau view Pengaturan):** Halaman penuh untuk Tema (Otomatis/Terang/Gelap), Pengingat SLA, Pasang Aplikasi (PWA), dan info sesi/Keluar.

## 5. Navigasi & Operasional Tiket
- **Desktop Sidebar:** Sidebar profesional (ikon + label jelas, tanpa floating FAB hijau raksasa bergaya mobile). Topbar menampilkan judul halaman aktif, badge role/area, status sinkronisasi, dan CTA **`+ Tambah tiket`**.
- **Tampilan Default Desktop = List/Table Padat** (dengan toggle ke Kartu ringkas): setiap baris menampilkan status rail `3px` di sisi kiri, timer monospace, judul & nomor tiket, area, tim/PIC, dan waktu buka/SLA.
- **Hierarki Aksi:** Maksimal **2 tombol** langsung per baris/kartu (`Selesai` + `FU WA`); aksi sekunder (`Tahan`, `Ubah`, `Buka kembali`, `Arsipkan`) masuk menu overflow `•••`. Tidak boleh ada tombol patah 2 baris.
- **Detail Tiket = Slide-over Drawer (Desktop) / Bottom Sheet (Mobile):** Klik baris/kartu membuka detail lengkap tanpa kehilangan posisi scroll.
- **Modal Tambah Tiket (Paste WA):** Dibuka dari `+ Tambah tiket` / tombol `+` mobile, lengkap dengan **preview hasil parsing** (nomor tiket, lokasi, perangkat, PIC, area) sebelum disimpan.
- **Power-User Shortcuts (Desktop):** `/` fokus ke pencarian, `N` buka modal tambah tiket, `Esc` tutup drawer/modal (nonaktif saat mengetik di input/textarea).

## 6. Standar Mobile (< 768px — Native-Grade)
- **Header 1 baris ringkas:** Brand + indikator sync + aksi akun/keluar (jangan taruh `Pasang aplikasi` di header mobile).
- **KPI strip horizontal** & **filter status 1 baris geser horizontal** (`overflow-x-auto`) — daftar tiket harus langsung terlihat tanpa scroll 2 layar.
- **Bottom navbar:** 4–5 item seimbang dengan tombol `+` di tengah; beri `padding-bottom` + `env(safe-area-inset-bottom)` agar konten bawah tidak tertutup navbar.
- **Bottom sheet & touch target:** Modal/detail di mobile tampil sebagai bottom sheet (`max-h-[85dvh]`), semua target sentuh minimal `44×44px`.

## 7. Kualitas Teknis, Feedback & Anti-Patterns
- **Error & Loading State:** Jika request simpan gagal (4xx/5xx), tampilkan toast/banner error dengan pesan server yang jelas + tombol *Coba lagi / Batalkan* (jangan diam-diam menumpuk di `Antrean`). Gunakan *skeleton loading* saat data sedang dimuat.
- **Modal Hygiene:** Struktur flex column (`header` tetap, `body` `overflow-y-auto` dengan padding cukup, `footer` tetap) agar tidak pernah memotong konten.
- **Search Hygiene:** Semua input search wajib `type="search"`, `autoComplete="off"`, dan `name` unik agar bebas autofill browser.
