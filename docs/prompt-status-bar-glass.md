# Prompt: Samakan area status bar dengan header (efek glass iOS 26)

Salin teks di bawah ini ke Claude, beserta akses ke repository FiberStar SLA (Next.js 15 App Router, TypeScript).

---

Aplikasi ini adalah PWA dashboard operasional (tema gelap/terang, dipakai dari iPhone). Saat dibuka di Safari di iPhone 12, area status bar (bagian berisi jam, sinyal, baterai) masih terlihat terpisah dari header aplikasi. Saya ingin hasilnya seperti situs freemilk.ai atau WhatsApp: status bar menyatu mulus dengan bagian atas halaman, terasa seperti UI native dengan efek glass iOS 26/27 (Liquid Glass).

## Kondisi saat ini (sudah ada, jangan dihapus)

- `app/layout.tsx`:
  - `viewport` dengan `viewportFit: "cover"`.
  - `appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "TRIDENT JKT" }`.
  - Skrip inline di awal `<body>` yang membaca tema dari `localStorage` (`trident_theme_v1`: `dark`/`light`/`system`), menyetel `document.documentElement.dataset.theme` dan `colorScheme`, lalu membuat/mengisi satu `<meta name="theme-color">` mengikuti tema aplikasi (bukan `prefers-color-scheme`).
- `components/dashboard/DashboardContext.tsx`: `useEffect` tema yang memperbarui `dataset.theme` dan meta `theme-color` setiap kali pengguna ganti tema dari Settings.
- `app/globals.css`:
  - Header mobile `.mobile-header` bersifat `fixed`, latar `--glass` semi-transparan + `backdrop-filter: blur`, tinggi minimum `--mh-h` (54px), padding atas `calc(8px + env(safe-area-inset-top))`.
  - Warna tema di `:root` dan `:root[data-theme="dark"]`: canvas `#F7F7F5` (terang) / `#090A0C` (gelap), glass `rgba(255,255,255,0.78)` / `rgba(17,19,23,0.72)`.
- Saat ini meta theme-color diisi `#0F1014` (gelap) / `#FDFDFD` (terang) — hasil komposit glass di atas canvas.

## Yang saya inginkan

1. Status bar Safari tidak lagi terlihat seperti strip warna asing di atas header; transisi dari status bar ke header harus mulus, seperti aplikasi native iOS 26/27.
2. Efek glass/blur (backdrop-filter) pada header tetap ada dan justru harus terasa benar: konten yang di-scroll harus nampak lembut di belakang header.
3. Tetap bekerja untuk dua tema (gelap dan terang) dan untuk tema `system`, termasuk saat pengguna ganti tema tanpa reload.
4. Mode PWA yang terpasang ke home screen harus tetap (atau menjadi) sempurna: konten memanjang sampai di belakang status bar dan header glass membungkusnya, seperti WhatsApp.
5. Jangan merusak halaman lain (login, modal, drawer, toast) dan jangan menambah dependensi baru.

## Batasan teknis yang perlu kamu pahami (dan kerjakan di dalam batas ini)

- Safari iOS hanya mengecat area status bar dengan warna solid dari `<meta name="theme-color">`; nilai alpha/transparan diabaikan. Tidak ada cara membuat Safari meng-blur konten di area itu — ilusi "menyatu" dicapai dengan menyetel warna yang tepat.
- Referensi yang bisa kamu tiru: freemilk.ai memakai satu `<meta name="theme-color" content="#fcfaf7">` yang sama persis dengan warna background halamannya, tanpa atribut `media`, tanpa perubahan dinamis.
- Kalau ada dua pendekatan (misal warna strip disamakan dengan warna komposit header vs warna canvas halaman), pilih dan jelaskan yang menghasilkan transisi paling mulus di Safari, lalu konsisten.

## Kriteria selesai

- Di Safari iPhone (uji di mode gelap dan terang), tidak ada garis/perbedaan warna yang terlihat antara status bar dan header aplikasi.
- Ganti tema dari halaman Settings langsung mengubah warna status bar tanpa reload.
- Saat di-scroll, konten lewat di belakang header dengan efek blur glass yang halus; header tidak "loplop" dengan konten di bawahnya.
- Setelah Add to Home Screen, aplikasi terbuka tanpa address bar dan status bar menyatu dengan header (efek glass penuh).
- `npm run typecheck` dan `npm run build` lulus.
