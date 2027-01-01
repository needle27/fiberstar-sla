# CURRENT ARCHITECTURE ANALYSIS — FiberStar SLA (TRIDENT JKT)

> Audit AS-IS berdasarkan pembacaan langsung source code pada HEAD `e23edcb` (working tree bersih; `stash@{0}` berisi backup lokal sebelum sinkron ke `origin/main`). Tanggal audit: 2026-12-28. Tidak ada perubahan kode aplikasi. Seluruh referensi `path:baris` diverifikasi dari source aktual; hal yang tidak dapat diverifikasi dinyatakan eksplisit di Bagian 18.

## 1. Executive Summary

Aplikasi ini adalah **dashboard operasional SLA tiket gangguan fiber** (target 95%, area Jakarta Raya/JKT) berbasis **Next.js App Router** dengan tiga lapis utama: `app/` (routing + 8 API route), `components/dashboard/` (UI + state klien + sinkronisasi offline), dan `lib/` (domain rules + akses penyimpanan). Produksi ditargetkan ke **Supabase PostgreSQL (database-only, tanpa Supabase Auth)** dengan mode transisi `redis` (Upstash) dan `file` (`.data/*.json`) (`README.md:5`, `lib/backend.ts:3-13`).

Arsitektur saat ini **berfungsi secara logis dan cukup aman di sisi server** (sesi HMAC + reload user dari DB, cakupan area ditegakkan di API, optimistic concurrency via `version`, ETag digest, antrean offline), tetapi **terkonsentrasi pada dua "god module"**: `components/dashboard/DashboardContext.tsx` (854 baris, ~60 field context) dan `lib/sla.ts` (912 baris, mencampur matematika SLA, filter, KPI, template WhatsApp, CSV, dan link). Hampir seluruh UI bergantung pada satu context tunggal yang me-render ulang setiap 15 detik akibat `setNow(Date.now())` (`DashboardContext.tsx:371-374`).

Dokumentasi internal sudah **tidak sinkron dengan kode**: `docs/architecture.md:14-51` masih merujuk `Dashboard.tsx`, `FilterBreakdown.tsx`, `KpiPanels.tsx`, `TicketViews.tsx`, `app/page.tsx`, dan store Redis/file saja; `docs/ui-refactor-plan.md:3,61-106` menyatakan fase 4–7 belum selesai dan `scripts/check-classes.mjs` tidak ada.

Tidak ada unit/integration test maupun linter; CI hanya menjalankan `npm ci`, `npm run typecheck`, `npm run build` dengan env placeholder (`.github/workflows/ci.yml:18-24`, `package.json:5-10`).

## 2. Project Overview

| Aspek | Fakta dari source |
| --- | --- |
| Nama / versi | `fiberstar-sla` v1.3.1, brand "TRIDENT JKT" (`package.json:2-3`, `app/layout.tsx:5`) |
| Tujuan | Countdown SLA tiket gangguan fiber, alarm ≤1 jam / ≤30 menit / Over SLA, KPI 95% per tim (`README.md:3-17`, `components/dashboard/alerts.ts:4`) |
| Stack | Next.js `^15.1.0`, React `^19.0.0`, TypeScript `^5.6.0` strict, `pg ^8.23.1` (devDep), `@upstash/redis ^1.41.1` (`package.json:11-24`, `tsconfig.json:7-9`) |
| Peran | `PIC_AREA`, `LEADER_AREA`, `SUPER_ADMIN` (`lib/types.ts:97`, `lib/permissions.ts:3-17`) |
| Area | `jkt` (Jakarta Raya / JKT) di-bootstrap otomatis; bootstrap juga memigrasikan `jak1`/`jak2` lama ke `jkt` (`lib/store.ts`) |
| Deploy | Vercel (target utama) + Dockerfile untuk preview FreeMilk (`README.md:73-84`, `Dockerfile:1-23`) |
| PWA | `app/manifest.ts:3-24`, `public/sw.js:1-38` (network-first shell, `/api/` tidak dicache), `beforeinstallprompt` di `DashboardContext.tsx:281-299` |
| Observabilitas | Tidak ada logging terstruktur / APM; `console.error` hanya di `app/error.tsx:7` |

## 3. Current Directory Structure

```text
app/
  layout.tsx                     # Root HTML, metadata PWA, inline boot theme script (45)
  globals.css                    # stylesheet utama + token + dark overrides (1367)
  error.tsx / global-error.tsx / not-found.tsx / manifest.ts
  login/
    page.tsx                     # Login + ganti password wajib + efek visual (551)
    login.css                    # design system terpisah halaman login (693)
  (app)/
    layout.tsx                   # Server gate getSession() + DashboardProvider + AppShell (16)
    loading.tsx, page.tsx, tickets/page.tsx, teams/page.tsx, users/page.tsx, settings/page.tsx
  api/
    login/route.ts               # POST login, DELETE logout (72)
    me/route.ts                  # GET current user (15)
    me/password/route.ts         # POST self-service password change (61)
    areas/route.ts               # GET area per scope (21)
    users/route.ts               # GET/POST/PATCH/DELETE user management (113)
    teams/route.ts               # GET/POST/DELETE global teams (65)
    incidents/route.ts           # GET ETag pull, POST upsert, DELETE archive/permanent (203)
    presence/route.ts            # POST heartbeat, GET online users (25)
components/dashboard/
  DashboardContext.tsx           # God context: state, aksi, efek, derived (854)
  useDashboardSync.ts            # pull/flushQueue/call, cache, offline queue (288)
  AppShell.tsx                   # layout + navigasi + 9 overlay (307)
  storage.ts                     # localStorage cache & queue per user (94)
  alerts.ts, useLiveNow.ts, useDialog.ts, ui.tsx, bootstrapIcons.ts, types.ts
  AddTicketModal.tsx, BootLoader.tsx, ConfirmDialog.tsx, DetailDrawer.tsx,
  RfoPanel.tsx, RouteLoader.tsx, TicketViews2.tsx
  modals/  ChangePasswordModal.tsx, IncidentModals.tsx (5 modal, 373),
           InstallHelpModal.tsx, SignOutModal.tsx
  pages/   DashboardPage.tsx (771), TicketsPage.tsx (170), TeamsPage.tsx (522),
           UsersPage.tsx (383), SettingsPage.tsx (140), dashboard-sla.css (325)
lib/
  types.ts (133), auth.ts (101), permissions.ts (25), users.ts (98),
  rate-limit.ts (118), backend.ts (44), postgres.ts (78), redis.ts (34),
  store.ts (633), sla.ts (912), parser.ts (588), rfoAnalysis.ts (308),
  teams.ts (121), areas.ts (34), filters.ts (27), samples.ts (71)
db/migrations/001_init.sql       # 5 tabel + RLS + revoke PostgREST (153)
scripts/                         # make-icons.mjs, migrate-redis-to-postgres.mjs, smoke-postgres.mjs
docs/                            # architecture.md (usang), ui-refactor-plan.md, runbooks/supabase-cutover.md
.github/workflows/               # ci.yml, icons.yml
public/                          # sw.js, icon.svg, icon-*.png, apple-touch-icon.png
```

## 4. Application Architecture

Batas lapisan yang **aktual**: Server Component hanya dipakai untuk *gate* sesi dan pembungkus halaman (`app/(app)/layout.tsx:8-15`, `app/(app)/*/page.tsx` 5–7 baris). Seluruh logika dashboard berjalan di Client Component di bawah `DashboardProvider`. Tidak ada server action; semua mutasi lewat `fetch` ke App Router API.

```mermaid
flowchart TB
  subgraph Client["Browser / PWA (Client Components)"]
    ROOT["app/layout.tsx<br/>boot theme + global CSS"]
    LOGIN["app/login/page.tsx<br/>login & forced password change"]
    GATE["app/(app)/layout.tsx (Server)<br/>getSession() → redirect /login"]
    CTX["DashboardContext.tsx (854 baris)<br/>~60 field state/action + derived"]
    SYNC["useDashboardSync.ts<br/>ETag pull · queue · retry"]
    LS["storage.ts + useLiveNow.ts<br/>localStorage + 1s ticker"]
    SHELL["AppShell.tsx<br/>9 modal/drawer + toast + nav"]
    PAGES["pages/{Dashboard,Tickets,Teams,Users,Settings}Page.tsx"]
    ROOT --> LOGIN
    ROOT --> GATE
    GATE --> CTX
    CTX --> SYNC
    SYNC --> LS
    CTX --> SHELL
    CTX --> PAGES
  end

  subgraph Server["Next.js Route Handlers (Server Only)"]
    API["app/api/* (8 route)"]
    AUTH["lib/auth.ts + lib/rate-limit.ts"]
    DOMAIN["lib/parser.ts · lib/sla.ts · lib/rfoAnalysis.ts<br/>lib/permissions.ts · lib/teams.ts · lib/areas.ts"]
    STORE["lib/store.ts<br/>3 backend + mapper + audit + version check"]
    API --> AUTH
    API --> DOMAIN
    API --> STORE
    AUTH --> STORE
  end

  subgraph Storage["Persistent Backends"]
    PG[("Supabase PostgreSQL<br/>namespace-scoped")]
    REDIS[("Upstash Redis<br/>fiberstar:*")]
    FILE[(".data/*.json<br/>dev/preview")]
  end

  SYNC -->|"fetch /api/incidents"| API
  SHELL -->|"/api/login, /api/me/password"| API
  PAGES -->|"/api/users, /api/presence, /api/teams"| API
  LOGIN -->|"/api/login, /api/me/password"| API
  STORE --> PG
  STORE --> REDIS
  STORE --> FILE
```

Karakteristik arsitektural penting:
- **Monolitik di dua titik**: context klien (`DashboardContext.tsx:75-177,187-854`) dan modul domain (`lib/sla.ts:1-912`).
- **Optimistic UI + offline-first**: semua mutasi tiket memperbarui `itemsRef`/`setItems`/`localStorage` lebih dulu lalu `call("POST"|"DELETE")` (`DashboardContext.tsx:460-679`, `useDashboardSync.ts:172-219`).
- **Server sebagai otoritas**: validasi area/role ada di API (`app/api/incidents/route.ts:33-36,108-131`), bukan sekadar sembunyi tombol (`docs/architecture.md:9`, `README.md:117`).

## 5. Application Initialization Flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant RL as app/layout.tsx (Server)
  participant AL as app/(app)/layout.tsx (Server)
  participant DP as DashboardProvider (Client)
  participant SY as useDashboardSync
  participant API as API Routes
  participant DB as lib/store → Backend

  B->>RL: GET /
  RL-->>B: HTML + inline theme script (app/layout.tsx:32-40)
  Note over B: localStorage trident_theme_v1 → data-theme sebelum paint
  B->>AL: render (app/(app)/layout.tsx:8)
  AL->>DB: getSession() → verifySessionToken + getUserById (lib/auth.ts:64-87)
  alt tidak ada sesi / mustSetPassword
    AL-->>B: redirect("/login") (app/(app)/layout.tsx:10)
    B->>API: POST /api/login (app/login/page.tsx:360)
    API-->>B: Set-Cookie fs_session + {mustSetPassword}
    alt mustSetPassword
      B->>API: POST /api/me/password (app/login/page.tsx:390)
    end
    B->>AL: router.replace("/") + refresh()
  else sesi valid
    AL->>DP: <DashboardProvider initialMe={session}><AppShell>
    DP->>API: GET /api/me (DashboardContext.tsx:323)
    API-->>DP: user terbaru → setMe
    DP->>API: GET /api/areas (DashboardContext.tsx:329)
    API-->>DP: areas → setAreas + setSelectedAreaId
    opt canUsers
      DP->>API: GET /api/users (DashboardContext.tsx:361)
    end
    DP->>SY: mount hook (userId = me.id)
    SY->>SY: setStorageUserId(userId) + readIncidentCache + readTeamCache (useDashboardSync.ts:221-238)
    alt queue tidak kosong
      SY->>API: flushQueue() → POST/DELETE /api/incidents
    else
      SY->>API: GET /api/incidents (If-None-Match: lastEtag)
    end
    API->>DB: listIncidentsDigest / listIncidents / listTeams
    DB-->>API: data atau 304
    API-->>SY: {incidents, teams} + ETag
    SY->>SY: setItems, adoptTeams, setTeams, write caches, setLoaded(true)
    DP->>B: AppShell + halaman aktif + BootLoader fade-out (BootLoader.tsx:11-19)
  end
```

Preferensi lokal dibaca di mounts (`DashboardContext.tsx:273-300`: `VIEW_KEY`, `ALERT_KEY`, `beforeinstallprompt`), tema diterapkan via efek + `matchMedia` (`:302-318`), dan service worker `/sw.js` didaftarkan di `useDashboardSync.ts:240-242`.

## 6. Authentication Flow

```mermaid
flowchart TD
  A["POST /api/login<br/>username + password"] --> B{"tooManyAttempts(ip)?<br/>lib/rate-limit.ts:31"}
  B -->|ya| L429["429 Too Many Requests"]
  B -->|tidak| C{"SESSION_SECRET ada?<br/>app/api/login/route.ts:30"}
  C -->|tidak| E500["500 server not configured"]
  C -->|ya| D["ensureBootstrapUsers()<br/>lib/store.ts:590"]
  D --> F{"user aktif &<br/>verifyPassword scrypt?<br/>lib/users.ts:64"}
  F -->|tidak| G["recordFailure(ip) → 401"]
  F -->|ya| H["clearFailures(ip)<br/>bangun SessionUser"]
  H --> I["Set-Cookie fs_session = base64url(payload).HMAC-SHA256<br/>httpOnly, secure(prod), sameSite=lax, 30 hari<br/>lib/auth.ts:32-35,93-101"]
  I --> J{"mustSetPassword &&<br/>role != SUPER_ADMIN?"}
  J -->|ya| K["LoginForm modal forced change<br/>app/login/page.tsx:371-378"]
  K --> M["POST /api/me/password<br/>bucket pw:ip terpisah"]
  M --> N["sessionVersion++ → 500 → requireLogin<br/>app/api/me/password/route.ts:46-57"]
  J -->|tidak| O["router.replace('/') + refresh()"]

  P["Setiap request /api/* & (app)/layout"] --> Q["getSession()<br/>lib/auth.ts:64-87"]
  Q --> R{"HMAC valid &<br/>user aktif &<br/>sessionVersion cocok?"}
  R -->|tidak| S["401 / redirect /login"]
  R -->|ya| T{"mustSetPassword?"}
  T -->|ya, kecuali /api/me & /api/me/password| S
  T -->|tidak| U["SessionUser otoritatif dari DB"]
```

Poin verifikasi:
- Password di-hash `scrypt` + salt 16 byte, dibanding dengan `timingSafeEqual` (`lib/users.ts:58-70`); cookie ditandatangani HMAC-SHA256 + `timingSafeEqual` (`lib/auth.ts:22-30,37-62`).
- `getSession()` **memuat ulang role, areaIds, active, sessionVersion dari storage** setiap request sehingga cookie lama tidak menyimpan izin basi (`lib/auth.ts:69-83`).
- Rate limit: 5 gagal / 10 menit per IP, terpisah antara login dan `pw:<ip>`; **di-skip seluruhnya pada `STORAGE_BACKEND=file`** (`lib/rate-limit.ts:5-8,17-22,31-32`, `app/api/me/password/route.ts:19-24`).
- Bootstrap: `superadmin` dari `APP_PASSWORD`, 9 PIC + 2 Leader nonaktif dengan password awal `fiberstar2026` dan `mustSetPassword: true` (`lib/store.ts:590-632`, `app/api/users/route.ts:34,73`).

## 7. DashboardContext Analysis

Definisi tipe di `components/dashboard/DashboardContext.tsx:75-177`, provider di `:187-854`, `useDashboard()` di `:181-185` (17 pemanggil di `components/dashboard`). Nilai context dibangun literal di `:834-851` tanpa pemisahan slice.

| Nama State/Fungsi | Jenis | Tanggung Jawab | Digunakan Oleh |
| --- | --- | --- | --- |
| `me`, `setMe` | State | Sesi aktif hasil `initialMe` + `GET /api/me` (`:191,323-328`) | `AppShell`, halaman, aksi role |
| `areas`, `selectedAreaId`, `setSelectedAreaId` | State | Daftar area aktif & area pilihan untuk tiket baru (`:189-190,329-334`) | `AddTicketModal`, `saveTeam`, `ingest`, `UsersPage` |
| `users`, `setUsers` | State | `UserPublic[]` untuk manajemen akun (`:192,357-369`) | `UsersPage` |
| `role`, `canTicket`, `canTeam`, `canUsers` | Derived | Turunan `me.role` via `lib/permissions.ts` (`:239-242`) | `AppShell`, `TicketsPage`, `TeamsPage`, `UsersPage`, `SettingsPage` |
| `items`, `setItems`, `itemsRef` | State + Ref | Tiket aktif + ref sinkron untuk mutasi tanpa stale closure (`:45-46` di sync, `:490-679`) | Internal context & `useDashboardSync` |
| `teams`, `setTeams` | State | Daftar tim + sinkronisasi `adoptTeams` (`:244-261`) | `AppShell`, `DashboardPage`, `TeamsPage`, `DetailDrawer` |
| `loaded`, `online`, `pendingCount`, `syncing` | State | Status boot, koneksi, antrean offline, indikator sinkron (`:34-37` sync) | `AppShell`, `BootLoader`, halaman (skeleton) |
| `pull`, `flushQueue`, `discardQueue`, `call` | Fungsi | Tarik data ETag, kirim antrean, buang antrean, kirim mutasi (`:268-271`, sync `:60-219`) | `AppShell`, `useDashboardSync`; `call`/`itemsRef` hanya internal |
| `now`, `setNow` | State | Jam context, diperbarui tiap 15 detik (`:193,371-374`) | `DashboardPage`, `TicketsPage`, `TeamsPage`, derived KPI |
| `filter`, `setFilter`, `period`, `setPeriod`, `sort`, `setSort`, `query`, `setQuery` | State | Filter/periode/urutan/pencarian tiket (`:194-196,207`) | `TicketsPage`, `DashboardPage`, `ingest` (reset filter) |
| `viewMode`, `switchView` | State + Fungsi | `card`/`compact`, dipersist ke `VIEW_KEY` (`:197,425-428`) | `TicketsPage` |
| `theme`, `setTheme` | State | `light`/`dark`/`system`, `data-theme` + `theme-color` (`:198-202,302-318`) | `SettingsPage`, inline boot script `app/layout.tsx:38` |
| `alertsOn`, `toggleAlerts` | State + Fungsi | Alarm audio/browser, baseline `alertedRef`, interval 1s (`:203,376-444`) | `SettingsPage`, `AppShell` |
| `installPrompt`, `installed`, `triggerInstall`, `installHelpOpen`, `setInstallHelpOpen` | State + Fungsi | PWA install prompt & bantuan (`:204-206,281-299,446-458`) | `AppShell`, `InstallHelpModal`; `installPrompt` tidak dipakai UI |
| `toast`, `say`, `sayAction`, `dismissToast` | State + Fungsi | Notifikasi + undo "Urungkan" (`:208,223-236`) | `AppShell`, semua aksi/halaman |
| `addOpen`, `setAddOpen` | State | Modal tambah tiket (`:209`) | `AppShell`, `AddTicketModal` |
| `detailId`, `setDetailId` | State | Drawer detail tiket (`:210`) | `AppShell`, `DetailDrawer`, `TicketViews2` |
| `holdTarget`, `doneTarget`, `editTarget`, `deleteTarget`, `permanentDeleteTarget` (+ setter) | State ×5 | Target modal aksi tiket (`:211-215`) | `AppShell`, `TicketViews2`, `DetailDrawer`, `TicketsPage` |
| `passwordOpen`, `signOutOpen` (+ setter) | State ×2 | Modal ganti password & konfirmasi keluar (`:216-217`) | `AppShell`, `SettingsPage` |
| `periodItems`, `periodLabel` | Derived | `filterByPeriod(items, period, now)` (`:797-798`) | `DashboardPage`, `TicketsPage`, `copyKpiWA`, `exportCsv` |
| `kAll`, `kTeams` | Derived | `kpiAll` & `kpiByTeam` (`:799-800`) | `DashboardPage`, `TeamsPage`, `TicketsPage`, WA recap |
| `c`, `list`, `resolvedActiveIds` | Derived | `counts`, `visible`, daftar resolved belum arsip (`:801-806`) | Tabs filter, `TicketsPage`, `DetailDrawer` |
| `ingest`, `loadSample` | Fungsi | Parse + `mergeIngest` + optimistic + `call` (`:460-488`) | `AddTicketModal`, `TicketsPage` |
| `mutate`, `mutateMany` | Fungsi | Update satu/banyak tiket + bump `version` (`:490-521`) | Internal context; `mutateMany` dipakai `TicketsPage`, `saveTeam` |
| `startHold`, `resumeHold` | Fungsi | Mulai/selesai hold + `holdHistory` (`:523-555`) | `AppShell`, `TicketViews2` |
| `toggleResolve`, `completeTicket`, `toggleArchive` | Fungsi | Done/undo, done + RFO/notes, arsip (`:557-642`) | `AppShell`, `TicketViews2`, `TicketsPage` |
| `saveEdit`, `remove`, `deleteTickets` | Fungsi | Edit tiket, arsip, hapus permanen (`:644-679`) | `AppShell`, `EditModal`, `TicketViews2`, `DetailDrawer` |
| `copyFollowUp`, `copyKpiWA`, `copyTeamWA`, `exportCsv` | Fungsi | Template WA & ekspor CSV (`:681-684,808-832`) | `DetailDrawer`, `TicketsPage`, `TeamsPage`, `SettingsPage` |
| `logout`, `unauth` | Fungsi | `DELETE /api/login` + redirect; redirect 401 (`:237,686-689`) | `AppShell`; `unauth` hanya internal |
| `saveTeam`, `removeTeam`, `deactivateTeams` | Fungsi | CRUD tim + migrasi kode tim di tiket (`:691-795`) | `TeamsPage`; **`removeTeam` tidak dipanggil UI mana pun** |

Catatan penting: `DashboardContext.tsx:371-374` menjalankan `setNow(Date.now())` tiap 15 detik, yang mengubah *seluruh* objek `value` (`:834`) dan memicu re-render semua 17 konsumen, meskipun countdown 1 detik sudah ditangani secara terpisah oleh `useLiveNow.ts:6-29` via `useSyncExternalStore`.

## 8. Component Inventory

| Komponen / File | Baris | Peran | Catatan AS-IS |
| --- | --- | --- | --- |
| `AppShell.tsx` | 307 | Sidebar, topbar, bottom-nav, toast, mount 9 overlay (`:257-304`) | Semua modal selalu di-import & di-mount di root layout |
| `DashboardContext.tsx` | 854 | State/aksi/efek/derived terpusat | God context; tidak ada slice/provider turunan |
| `useDashboardSync.ts` | 288 | Pull ETag 45s, queue offline, retry, cache, SW | Ref `inflight`, `flushing`, `pulling`, `lastEtag` (`:39-45`) |
| `pages/DashboardPage.tsx` | 771 | KPI, grafik tren, insight, bottleneck, queue prioritas | Logika analitik tertanam di komponen (`:27-307`, `:322-486`) |
| `pages/TeamsPage.tsx` | 522 | Ranking, spotlight, kelola tim, deteksi duplikat | Memanggil `kpiByTeam`, `resolvedCountsByTeam` langsung |
| `pages/UsersPage.tsx` | 383 | Daftar akun, online presence, tambah/reset password | Fetch `/api/users`, `/api/presence` langsung (`:43-65,211,260,335`) |
| `pages/TicketsPage.tsx` | 170 | Filter, sort, date range, bulk edit, CSV/WA | Tipis; mendelegasikan ke `TicketViews2` |
| `pages/SettingsPage.tsx` | 140 | Tema, alarm, PWA, info versi, ekspor CSV | Consumes context |
| `TicketViews2.tsx` | 257 | `TicketRow`, `TicketCard`, `ticketTone` | `DetailDrawer.tsx:13` mengimpor util dari sini |
| `DetailDrawer.tsx` | 143 | Drawer detail tiket + aksi + `RfoPanel` | Pakai `useLiveNow` 1s |
| `RfoPanel.tsx` | 64 | Visualisasi `analyzeIncident` + salin draft RFO | `useMemo(analyzeIncident)` |
| `AddTicketModal.tsx` | 181 | Paste teks WA → `parseAll` preview → `ingest` | Baca `?text=`/`?title=` share target (`:19-25`) |
| `modals/IncidentModals.tsx` | 373 | `HoldModal`, `DoneModal`, `EditModal`, `ConfirmArchiveModal`, `ConfirmDeleteModal` | 5 modal dalam 1 file; `createPortal` + `useDialog` |
| `modals/ChangePasswordModal.tsx` | 92 | Ganti password sendiri | Set `sessionStorage fs_pw_changed` (`:47`) |
| `modals/SignOutModal.tsx`, `InstallHelpModal.tsx`, `ConfirmDialog.tsx` | 22 / 36 / 43 | Dialog konfirmasi & bantuan | `ConfirmDialog` dipakai `UsersPage` |
| `BootLoader.tsx`, `RouteLoader.tsx` | 59 / 22 | Splash data awal & loading route | Fade 460ms |
| `ui.tsx`, `bootstrapIcons.ts` | 53 / 33 | `Icon`, `Skeleton`, `EmptyState`, peta path SVG | Primitive UI paling dasar (hanya 3 komponen) |
| `useDialog.ts`, `types.ts` | 57 / 2 | Focus trap + Escape + `aria-modal`; tipe UI | `app/login/page.tsx:293-326` **tidak** memakai hook ini |
| `alerts.ts`, `storage.ts`, `useLiveNow.ts` | 71 / 94 / 29 | Audio/Notification SLA, cache+queue, ticker bersama | Rate internal. |

Halaman App Router `(app)/*/page.tsx` hanya pembungkus 5–7 baris; tidak ada `loading.tsx` per halaman selain root `(app)/loading.tsx:1-5`.

## 9. Business Logic Analysis

| Domain | Lokasi | Aturan aktual |
| --- | --- | --- |
| Parsing pesan WA | `lib/parser.ts:6-36` regex, `:73-221` helper, `parseBlock:224-581`, `parseAll:582-588` | Memecah blok `[INCIDENT/TROUBLESHOOT/FISHBONE/...]`, menghapus prefix WA, mengekstrak ticket/CRT/tanggal (format `INCYYMMDDHHMMSS`, `T####-YYMMDD-##`, ISO/DMY WIB), `Open Date/Time` vs `Log Awal`/`ID Tiket`/`Waktu Paste`/`TT Release`, mention PIC, kontak, port/PON, action item |
| Normalisasi tiket | `lib/sla.ts:140-174` | `DEFAULT_SLA_HOURS = 6` (`:5`), `SLA_TARGET = 95` (`:6`), WIB `UTC+7` (`:7`), `normalizeIncident` mengisi field wajib |
| Matematika SLA | `lib/sla.ts:20-137` | Deadline = `openedAt + slaHours*3600`; `stopTime` = `resolvedAt` atau `restoredAt` (`:23-27`); `totalPausedSec` termasuk hold berjalan (`:30-36`); `signedRemaining` berhenti saat Done/link up (`:39-49`); `isCritical ≤1j`, `isWarning 1–2j` (`:69-79`); `isOverdue`, `isLate`, `isDoneLate` (`:58-67`) |
| Filter & KPI | `lib/filters.ts:12-27`, `lib/sla.ts:176-247,359-621` | `counts` dan `visible` berbasis `FILTER_SPECS`; `kpiAll`/`kpiByTeam` menghitung `pct = met/(met+breached)` (`:482-493`), tier tim `elite/target/chase/focus/standby` (`:501-621`), `neededForSlaTarget` (`:516`) |
| Analisis RFO & bottleneck | `lib/rfoAnalysis.ts:10-17` regex, `:50-119`, `analyzeIncident:123-240`, `summarizeBottlenecks:266-308` | Mendeteksi tahap dispatch/travel/pause/hold/field/recovery dari log action item, kategori penyebab, draft RFO, ringkasan bottleneck |
| Template komunikasi & ekspor | `lib/sla.ts:622-912` | `buildTeamAppreciationWA`, `buildFollowUpWA` (`:637-791`, 155 baris), `buildKpiRecapWA`, `incidentsToCsv` (`:833-900`), `toMapsLink`, `toWaLink` |
| Izin & cakupan | `lib/permissions.ts:3-25` (duplikat di `lib/users.ts:72-98`) | `PIC_AREA`: tiket & tim; `LEADER_AREA` + `SUPER_ADMIN`: akun; `canDeleteTickets`: Leader/Super; cakupan area `session.areaIds` ditegakkan di API |
| Audit & concurrency | `lib/store.ts:54-107,290-362` | `auditedIncident` mencatat `activity` + actor; idempoten untuk retry offline (`:308-310`); konflik bila `version` lebih baru atau sama tapi payload beda (`:312-320`); bump `sessionVersion` membatalkan sesi |
| Alert SLA | `components/dashboard/alerts.ts:26-71`, `DashboardContext.tsx:376-423` | Level `60m`/`30m`/`over`, audio WebAudio + Notification API, baseline seeding agar alarm lama tidak berbunyi saat aktif |
| Offline sync | `useDashboardSync.ts:48-219`, `storage.ts:5-94` | Antrean `POST`/`DELETE` per user di `localStorage`; 4xx (kecuali 429) dibuang permanen, 5xx/429 tetap di antrean (`:129-145`); 409 conflict memicu `pull()` (`:199-217`) |

Duplikasi aturan ditemukan pada `lib/areas.ts:3-8` (`isAllAreaPlaceholder`) vs `app/api/areas/route.ts:7-12`, dan `lib/permissions.ts` vs `lib/users.ts:72-98`; `app/api/users/route.ts:4` masih mengimpor `canManageUsers` dari `lib/users.ts`, sementara route lain dari `lib/permissions.ts`.

## 10. Data Flow Architecture

```mermaid
flowchart LR
  UI["UI / Modal<br/>AddTicketModal · AppShell · TicketsPage"] -->|"aksi"| CTX["DashboardContext<br/>ingest / mutate / saveTeam"]
  CTX -->|"1. optimistic<br/>itemsRef + setItems + writeIncidentCache"| LS[("localStorage<br/>cache & queue per user")]
  CTX -->|"2. call(method, body)"| SY["useDashboardSync.call"]
  SY -->|"navigator.onLine=false / fetch gagal"| Q[("Queue localStorage")]
  SY -->|"online"| API["POST|DELETE /api/incidents"]
  Q -->|"flushQueue: online / poll 45s / visibility"| API
  API -->|"getSession + canAccessArea + unique ticket"| STORE["lib/store.pgUpsertIncidentsChecked"]
  STORE -->|"FOR UPDATE + version check + audit"| DB[("PostgreSQL / Redis / File")]
  STORE -->|"conflicts[]"| API
  API -->|"200 ok / 409 conflicts / 4xx reject / 5xx"| SY
  SY -->|"conflicts → refreshAfterMutation → pull()"| PULL["pull(): GET /api/incidents<br/>If-None-Match: ETag"]
  PULL -->|"digest cocok"| N304["304 → tidak transfer data"]
  PULL -->|"berubah"| STORE
  N304 --> CTX
  API -->|"200/304 + ETag"| CTX
  DB -->|"listIncidentsDigest / listIncidents + listTeams"| PULL
  PULL -->|"setItems, adoptTeams, write caches"| LS
  CTX -->|"derived: periodItems, kAll, kTeams, c, list"| RENDER["DashboardPage · TicketsPage · TeamsPage<br/>TicketViews2 · DetailDrawer"]
  TICK["useLiveNow (1s, useSyncExternalStore)"] --> RENDER
  CTX -->|"now (15s)"| RENDER
```

Alur baca juga mencakup data referensi terpisah: `/api/me`, `/api/areas`, `/api/users` (`DashboardContext.tsx:320-369`), `/api/presence` heartbeat 30s (`:341-355`) + GET 30s di `UsersPage.tsx:43-65`, dan `/api/teams` untuk `adoptTeams` (`:244-261`) serta CRUD tim (`:691-795`).

## 11. Dependency Mapping

```mermaid
flowchart TD
  subgraph UI["components/dashboard"]
    CTX["DashboardContext"]
    SYNC["useDashboardSync"]
    ST["storage.ts"]
    AL["alerts.ts"]
    LIVE["useLiveNow.ts"]
    TV["TicketViews2.tsx"]
    DD["DetailDrawer.tsx"]
    DP["pages/DashboardPage.tsx"]
    TP["pages/TeamsPage.tsx"]
    AP["modals/IncidentModals.tsx"]
  end
  subgraph LIB["lib"]
    SLA["sla.ts (912)"]
    PARSER["parser.ts (588)"]
    RFO["rfoAnalysis.ts (308)"]
    TEAMS["teams.ts"]
    AREAS["areas.ts"]
    FILT["filters.ts"]
    PERM["permissions.ts"]
    USERS["users.ts"]
    AUTH["auth.ts"]
    RL["rate-limit.ts"]
    BE["backend.ts"]
    PG["postgres.ts"]
    RD["redis.ts"]
    STORE["store.ts (633)"]
    TYPES["types.ts"]
  end
  CTX --> PARSER & SLA & TEAMS & PERM & AL & SYNC & ST & FILT
  SYNC --> SLA & TEAMS & ST
  ST --> SLA & TEAMS
  AL --> SLA
  TV --> SLA & PERM & TEAMS & LIVE & CTX
  DD --> SLA & PERM & TEAMS & LIVE & CTX & RFO & TV
  DP --> SLA & RFO & TEAMS & AREAS & CTX
  TP --> SLA & TEAMS & CTX
  AP --> SLA & TEAMS
  AUTH --> USERS & STORE & TYPES
  RL --> BE & PG & RD
  STORE --> BE & PG & RD & SLA & TEAMS & USERS & TYPES
  SLA --> FILT & TYPES
  RFO --> SLA & TYPES
  PARSER --> TYPES
  USERS --> TYPES
  PERM --> TYPES
```

Ketergantungan lintas-komponen yang patut dicatat: `DetailDrawer.tsx:13` → `ticketTone` dari `TicketViews2.tsx:17`; `RfoPanel.tsx:7` → `copyText` dari `DashboardContext.tsx:54`; `lib/samples.ts` 71 baris teks contoh diimpor context. Tidak ada dependensi UI eksternal (tanpa Tailwind, Radix, lucide; ikon SVG lokal `bootstrapIcons.ts`).

## 12. API and Backend Integration

| Endpoint | Method | Otorisasi | Perilaku kunci |
| --- | --- | --- | --- |
| `/api/login` | POST, DELETE | rate limit IP | `scrypt` verify, `mustSetPassword`, cookie HMAC; DELETE hapus cookie (`app/api/login/route.ts:10-72`) |
| `/api/me` | GET | `getSession({allowMustSetPassword:true})` | `toPublicUser` (`app/api/me/route.ts:8-15`) |
| `/api/me/password` | POST | sesi + limiter `pw:<ip>` | min 8 char, `sessionVersion++`, `requireLogin: true` (`app/api/me/password/route.ts:15-61`) |
| `/api/areas` | GET | sesi | area `active`, exclude placeholder "all", scope `session.areaIds` (`app/api/areas/route.ts:14-21`) |
| `/api/users` | GET/POST/PATCH/DELETE | `canManageUsers` (GET/POST), `SUPER_ADMIN` (PATCH/DELETE) | filter area scope, validasi role/area, soft-deactivate (`app/api/users/route.ts:12-113`) |
| `/api/teams` | GET/POST/DELETE | GET sesi; mutasi `canManageTeams` | tim **global**, cek duplikat `code` 409, POST max 200 (`app/api/teams/route.ts:12-65`) |
| `/api/incidents` | GET | sesi | ETag dari `listIncidentsDigest` → 304; filter `canAccessArea`; `rawText` di-strip store (`app/api/incidents/route.ts:38-60`, `lib/store.ts:51`) |
| `/api/incidents` | POST | sesi + validator area | max 500 tiket, cek duplikat nomor tiket global 409, `upsertIncidentsChecked` dengan `FOR UPDATE` + version + audit (`app/api/incidents/route.ts:62-137`, `lib/store.ts:290-362`) |
| `/api/incidents` | DELETE | `canDeleteTickets` jika `permanent`, jika tidak arsip | `permanent: true` → hard delete; default → set `isArchived` agar audit/KPI tetap ada (`app/api/incidents/route.ts:139-203`) |
| `/api/presence` | POST, GET | POST sesi; GET `canManageUsers` | heartbeat 90s window (`ONLINE_WINDOW_MS`), `touchUserPresence` (`app/api/presence/route.ts:7-25`) |

**Backend & skema**: `lib/backend.ts:3-13` memilih `STORAGE_BACKEND` eksplisit atau deteksi otomatis (`redis` → `postgres` → `file`); `dataNamespace()` (`:31-44`) memisahkan preview/produksi via `DATA_NAMESPACE`/`VERCEL_ENV`. `lib/store.ts:23-41` mengunci konfigurasi saat module load (`assertServerOnlyStorageConfig()`), mendefinisikan key Redis `fiberstar:*` dan path `.data/*.json`. `lib/postgres.ts:11-18` mengaktifkan SSL otomatis untuk Supabase/Vercel, pool `max` 2 di Vercel / 5 lokal (`:24-32`). Skema `db/migrations/001_init.sql` memuat 5 tabel (`areas`, `users`, `teams`, `incidents`, `login_attempts`) ber-`namespace`, RLS aktif + `revoke all ... from anon, authenticated` (`:137-153`). Migrasi **tidak otomatis** saat deploy (`README.md:84`).

## 13. Styling Architecture

Terdapat **tiga sistem CSS terpisah** tanpa shared token yang konsisten:

1. `app/globals.css` (1.367 baris): token `--canvas/--surface/--ink/--brand/--crit/--warn/--ok/--glass*` di `:root` (`:4-39`), override `:root[data-theme="dark"]` (`:41-60`), atau **blok `:root` kedua** (`:841`, `:1130-1149`) dengan override dark (`:1150-1165`) yang **menimpa nilai sebelumnya** — mis. `--canvas: #f2f2f7` (`:1132`), `--brand: #ff8a3d` dark (`:1160`), radius 12–20px (`:1141-1143`), sementara blok pertama `--canvas: #f7f7f5`, `--brand: #c2410c`, radius 5–6px (`:5-25`). Inline boot script `app/layout.tsx:38` meng-hardcode `#1C1C1E`/`#F9F9FB` yang cocok dengan blok kedua, bukan pertama. Banyak `@media` tersebar (`:557,746,783,823,945,956,960,986,1036,1046,1114,1119,1122,1282,1297,1351`).
2. `app/login/login.css` (693 baris): variabel sendiri `--orange`, `--spring`, `.fo-page` fixed viewport 100dvh (`:5-25`); visualisasi `FiberField` + pointer tilt di `app/login/page.tsx:9-214,328-353`.
3. `components/dashboard/pages/dashboard-sla.css` (325 baris): variabel scoped `.tj-dash` (`--tj-bg/--tj-surface/--tj-ink/--tj-accent`, `:2-20`) + override `[data-theme="dark"] .tj-dash` (`:21-31`), di-import langsung oleh `DashboardPage.tsx:23`.

Prinsip di `docs/ui-refactor-plan.md:5-10` (awalan kelas, dark hanya ganti token, satu sumber warna) **baru sebagian terpenuhi**: fase 4–7 masih tertunda, `scripts/check-classes.mjs` belum ada, dan aturan mati/duplikat masih terlihat (mis. `:root[data-theme="dark"] .panel, ... { box-shadow: none; }` di `app/globals.css:1217`, sementara `:1214-1216` memberi shadow pada selector yang sama). Aksesibilitas dasar ada: `useDialog.ts:15-57` (focus trap, Escape, return focus), `aria-live` di `BootLoader`, `AppShell` toast, `reduced-motion` di CSS.

## 14. Performance Analysis

| Mekanisme | Lokasi | Dampak AS-IS |
| --- | --- | --- |
| ETag digest 304 | `app/api/incidents/route.ts:43-48`, `lib/store.ts:420-475` | Menghemat transfer saat tidak ada perubahan; untuk Postgres digest menjalankan query `count`/`max(updated_at)` (`:441-447`), untuk Redis/file **membaca seluruh data** (`:452-460`) |
| Ticker countdown | `useLiveNow.ts:6-29` | Baik: 1s via `useSyncExternalStore`, hanya subscriber (`TicketViews2`, `DetailDrawer`) yang re-render |
| Context 15s tick | `DashboardContext.tsx:371-374` | **Boros**: `setNow` mengubah value context ~60 field → re-render seluruh 17 konsumen tiap 15 detik, termasuk recompute `useMemo` KPI/filter (`:797-806`) |
| Alert loop 1s | `DashboardContext.tsx:376-423` | Interval 1s aktif bila `alertsOn`, iterasi `itemsRef` tanpa state update kecuali alert baru |
| Polling | `useDashboardSync.ts:261-265` (45s), `DashboardContext.tsx:341-355` (presence 30s), `UsersPage.tsx:63` (presence 30s) | 3 siklus timer independen; presence GET + POST berjalan paralel |
| Duplicate check POST | `app/api/incidents/route.ts:87-106` | **Risiko**: memuat **seluruh** tiket di namespace (`listIncidentsForServer(null)`) pada setiap POST, bukan query indeks per nomor tiket |
| Payload `rawText` | `lib/store.ts:51,193` | `INCIDENT_LIST_SELECT` mengganti `raw_text` dengan `''::text`, menghemat bandwidth; `withRaw` mempertahankan `rawText` saat update (`:301`) |
| Cache & queue | `components/dashboard/storage.ts:28-94` | `JSON.stringify` seluruh `Incident[]` ke `localStorage` pada **setiap mutasi** (`DashboardContext.tsx:475,499,518,...`), potensial blocking pada dataset besar |
| Bundle | `components/dashboard/AppShell.tsx:8-14` | Semua 9 modal/drawer + `dashboard-sla.css` aktif di semua rute; `DashboardPage` memuat `SlaTrendChart`, `useCountUp`, `parseLog` (`:139,244`) meski hanya di `/` |

Tidak ada profiling runtime yang dilakukan (audit read-only), sehingga angka latency/render belum terverifikasi.

## 15. Code Complexity Analysis

| File | Jumlah Baris | Tanggung Jawab | Kompleksitas | Dependency | Temuan |
| --- | --- | --- | --- | --- | --- |
| `app/globals.css` | 1367 | Token, tema, layout, komponen, responsif | Sangat Tinggi | — | 2 blok `:root` + 2 blok dark yang saling menimpa; banyak `@media` tersebar; aturan duplikat (`:1214-1217`) |
| `lib/sla.ts` | 912 | SLA math, WIB, filter, KPI/tier, WA template, CSV, link | Sangat Tinggi | `filters`, `types` | God module 7 domain; `buildFollowUpWA` 155 baris (`:637-791`); 50+ export |
| `components/dashboard/DashboardContext.tsx` | 854 | State klien, aksi tiket/tim, efek, derived | Sangat Tinggi | `parser`, `sla`, `teams`, `permissions`, `alerts`, `sync`, `storage` | ~60 field context; 6 `useEffect`, 20+ `useCallback`; `setNow` 15s; `removeTeam`/`call`/`itemsRef`/`unauth` tak dipakai UI |
| `components/dashboard/pages/DashboardPage.tsx` | 771 | KPI, tren, insight, bottleneck, antrean prioritas | Sangat Tinggi | `sla`, `rfoAnalysis`, `teams`, `areas`, `context`, `dashboard-sla.css` | `buildTrend`/`SlaTrendChart`/`useCountUp`/`BottleneckSummaryItem` tertanam (`:100-307`); 12+ `useMemo` (`:322-486`) |
| `app/login/login.css` | 693 | Tampilan login satu layar | Tinggi | — | Sistem token & animasi terpisah dari app |
| `lib/store.ts` | 633 | 3 backend, mapper SQL, audit, version, bootstrap | Sangat Tinggi | `backend`, `postgres`, `redis`, `sla`, `teams`, `users` | `pgUpsertIncidents` 73 baris dengan `FOR UPDATE`, 60 kolom SQL hardcoded (`:174-188`); `kv*` 1 baris padat (`:407-417`); gaya campuran |
| `lib/parser.ts` | 588 | Parsing pesan WhatsApp | Sangat Tinggi | `types` | 25+ regex (`:6-36`), `parseBlock` 358 baris (`:224-581`) |
| `app/login/page.tsx` | 551 | Login, forced password, efek pointer, focus trap | Tinggi | API login/password | `FiberField` + `PasswordInput` + `LoginForm` + visual; duplikasi focus-trap `useDialog.ts` (`:293-326`) |
| `scripts/migrate-redis-to-postgres.mjs` | 539 | Migrasi data one-off | Tinggi | Redis, pg | Di luar runtime aplikasi; dry-run default |
| `components/dashboard/pages/TeamsPage.tsx` | 522 | Ranking tim + kelola tim | Tinggi | `sla`, `teams`, `context`, `useDialog` | 6 `useMemo` + `TeamEditDialog` dalam file sama (`:479+`) |
| `components/dashboard/pages/UsersPage.tsx` | 383 | Akun, presence, reset password | Tinggi | API users/presence, `context` | 4 komponen + 4 fetch langsung |
| `components/dashboard/modals/IncidentModals.tsx` | 373 | 5 modal tiket | Tinggi | `sla`, `teams`, `useDialog` | 5 export dalam satu file; `EditModal` ~174 baris (`:143-316`) |
| `components/dashboard/pages/dashboard-sla.css` | 325 | Style dashboard command center | Sedang | — | Token `--tj-*` terpisah dari `globals.css` |
| `lib/rfoAnalysis.ts` | 308 | Analisis log & draft RFO, bottleneck | Tinggi | `sla`, `types` | Heuristik regex (`:10-17`), `analyzeIncident` 118 baris |
| `components/dashboard/AppShell.tsx` | 307 | Navigasi + 9 overlay | Sedang | 10 komponen overlay, `permissions`, `areas` | Root mount semua modal |
| `components/dashboard/useDashboardSync.ts` | 288 | Pull, queue, retry, cache | Tinggi | `storage`, `sla`, `teams` | 5 ref sinkronisasi, loop 200 iterasi flush (`:115`) |
| `components/dashboard/TicketViews2.tsx` | 257 | Baris & kartu tiket + `ticketTone` | Sedang | `sla`, `useLiveNow`, `context` | Diekspor util ke `DetailDrawer` |
| `app/api/incidents/route.ts` | 203 | GET/POST/DELETE tiket | Tinggi | `store`, `auth`, `permissions` | POST memuat semua tiket (`:87`); dynamic import store redundant (`:200-203`) |
| `lib/types.ts` | 133 | Semua tipe domain | Sedang | — | `Incident` 44 field (`:26-69`), SQL memiliki >60 kolom |
| `lib/teams.ts` | 121 | Normalisasi & tampilan tim | Sedang | `types` | Tim global dipaksa `areaId=undefined` (`:26-28`) |
| `lib/rate-limit.ts` | 118 | Throttle login/password | Sedang | `backend`, `postgres`, `redis` | Query UPSERT besar (`:76-96`); dilewati di mode `file` |
| `app/api/users/route.ts` | 113 | CRUD user | Sedang | `store`, `users`, `permissions` | Default password `fiberstar2026` (`:34,73`) |
| `lib/auth.ts`, `lib/users.ts`, `lib/postgres.ts` | 101 / 98 / 78 | Sesi, user/password, pool | Sedang | — | Duplikasi permission di `users.ts:72-98` |
| Lainnya (23 file ≤ 72 baris) | ≤72 each | Route tipis, hook, util, primitive | Rendah | — | `docs/architecture.md` & `docs/ui-refactor-plan.md` usang |

## 16. Architecture Issues

1. **God Context tunggal & re-render 15 detik** — `DashboardContext.tsx:75-177,834-853` menggabungkan sesi, data, preferensi UI, overlay, turunan KPI, dan semua aksi bisnis; `setNow` tiap 15 detik (`:371-374`) memaksa seluruh context value berubah.
2. **God Module `lib/sla.ts` (912 baris)** — mencampur perhitungan SLA murni, format WIB, filter/urutan, KPI/tier, template WA panjang, CSV, dan generator link; sulit diuji terpisah dan menjadi bottleneck perubahan aturan bisnis.
3. **Logika analitik tertanam di `DashboardPage.tsx` (771 baris)** — trend, chart SVG, insight, priority queue, dan bottleneck tidak berada di `lib/` ataupun komponen terpisah, melanggar prinsip `docs/architecture.md:8`.
4. **Tiga sistem styling + duplikasi token yang saling menimpa** — `globals.css` (dua `:root` & dua dark block), `login.css`, `dashboard-sla.css`; warna status bar di-hardcode di `app/layout.tsx:38`; fase 4–7 `docs/ui-refactor-plan.md` belum dikerjakan.
5. **Dokumentasi arsitektur usang & minimnya guard otomatis** — `docs/architecture.md:14-51` merujuk file yang sudah tidak ada; tidak ada test/lint/CSS-class check, CI hanya `typecheck` + `build`.

Isu sekunder yang terverifikasi:
- **Duplikasi aturan**: `lib/permissions.ts` vs `lib/users.ts:72-98`; `lib/areas.ts:3-8` vs `app/api/areas/route.ts:7-12`; `app/api/incidents/route.ts:200-203` dynamic import store yang sudah di-import statis di `:3`.
- **Ketidakkonsistenan model tim**: `lib/teams.ts:26-28` & `app/api/teams/route.ts:34` memaksa tim global tanpa area, tetapi `DashboardContext.tsx:693-697` (`saveTeam`) tetap mengisi `areaId`/`area`; skema SQL masih memiliki FK `teams.area_id` + unique `(namespace, area_id, lower(code))` (`db/migrations/001_init.sql:50-54`).
- **Permukaan context mati**: `removeTeam`, `installPrompt`, `unauth`, `itemsRef`, `call`, `mutate` diekspos tapi tidak dipakai konsumen UI.
- **Ketergantungan lintas komponen**: `DetailDrawer.tsx:13` mengimpor `ticketTone` dari `TicketViews2.tsx`.
- **Skema DB lebih luas dari tipe TS**: `incidents` memiliki 60+ kolom (`db/migrations/001_init.sql:56-118`, `lib/store.ts:174`) sementara `Incident` hanya 44 field (`lib/types.ts:26-69`); banyak kolom legacy tidak dipetakan (`target_at`, `fiber_node`, `olts`, dll.).
- **Force-password bypass untuk Superuser** (`lib/auth.ts:73`, `app/api/login/route.ts:57`) — disengaja, tetapi `superadmin` memakai `APP_PASSWORD` bootstrap tanpa mekanisme expiry.

## 17. Technical Risks

| Risiko | Bukti | Dampak | Mitigasi saat ini |
| --- | --- | --- | --- |
| Refactor context berisiko memutus 17 konsumen & sinkronisasi offline | 17 `useDashboard()`, `DashboardContext.tsx:834-851` | Tinggi | Hanya `typecheck` + build; **tanpa test otomatis** |
| Konflik konkurensi / offline queue | `lib/store.ts:290-362`, `useDashboardSync.ts:102-219` | Tinggi | `FOR UPDATE`, `version`, idempotensi, 409 → pull; **tidak ada test concurrency** |
| Duplikasi tiket lintas area & beban POST | `app/api/incidents/route.ts:87-106` | Sedang–Tinggi | Cek global per POST; akan melambat seiring volume data |
| File backend tanpa rate limiting | `lib/rate-limit.ts:17-19,31-32`, `Dockerfile:22` | Tinggi (preview/public) | `STORAGE_BACKEND=file` hanya untuk dev, tapi `Dockerfile` memakainya sebagai default bila kunci kosong + password default `fiberstar2026` |
| Kredensial default & bootstrap | `app/api/users/route.ts:34,73`, `lib/store.ts:627`, `Dockerfile:23` | Tinggi | `mustSetPassword` untuk non-superuser; `APP_PASSWORD` lokal; **perlu audit environment produksi** |
| Storage `localStorage` penuh / multi-tab | `components/dashboard/storage.ts:28-94`, `useDashboardSync.ts:39-45` | Sedang | `try/catch` diam; scope per user ID, bukan per tab |
| Migrasi SQL manual & drift skema | `README.md:84`, `001_init.sql`, `lib/store.ts:174` | Sedang | `IF NOT EXISTS` aman diulang; runbook `docs/runbooks/supabase-cutover.md` |
| CSS regresi visual saat token diubah | `app/globals.css:4-60,1130-1165`, `app/layout.tsx:38` | Sedang | Tidak ada snapshot/visual test; fase 4–7 belum ada |
| Ketergantungan `x-forwarded-for` untuk rate limit | `app/api/login/route.ts:7-8` | Sedang | Dapat dipalsukan bila tidak ada proxy tepercaya di depan |

## 18. Final Assessment

### Ringkasan Arsitektur
FiberStar SLA adalah aplikasi **serverless Next.js 15 dengan arsitektur client-heavy, offline-first**: server memegang otoritas sesi/izin/penyimpanan (Postgres produksi, Redis/file transisi), sementara seluruh orkestrasi UI, cache, antrean offline, dan aksi bisnis berada di satu `DashboardContext` yang dibungkus `AppShell` di `app/(app)/layout.tsx`. Pemisahan `app/`, `components/dashboard/`, dan `lib/` sudah ada secara fisik, namun **pemisahan tanggung jawab masih bocor**: context memuat logika bisnis, halaman memuat analitik, `lib/sla.ts` memuat template teks, dan CSS memiliki tiga sistem token. Kualitas server-side relatif baik (HMAC + reload sesi, cakupan area, `FOR UPDATE` + version, ETag, RLS), tetapi jaring pengaman otomatis (test, lint, CSS check) belum ada.

### 5 Isu Arsitektur Paling Penting
1. `DashboardContext.tsx` (854 baris, ~60 field, re-render 15s) sebagai titik tunggal kegagalan & bottleneck performa.
2. `lib/sla.ts` (912 baris) sebagai god module pencampur aturan SLA, KPI, format, WA, dan CSV.
3. `DashboardPage.tsx` (771 baris) yang menyimpan analitik/trend/chart/bottleneck di dalam komponen UI.
4. Tiga sistem CSS dengan token yang saling menimpa + boot script tema yang hardcode warna (`app/globals.css`, `login.css`, `dashboard-sla.css`, `app/layout.tsx:38`).
5. Dokumentasi usang (`docs/architecture.md`) dan absennya test/lint/CI guard selain `typecheck` + `build`.

### File/Komponen Kompleksitas Tertinggi
`app/globals.css` (1.367) → `lib/sla.ts` (912) → `DashboardContext.tsx` (854) → `DashboardPage.tsx` (771) → `app/login/login.css` (693) → `lib/store.ts` (633) → `lib/parser.ts` (588, `parseBlock` 358 baris) → `app/login/page.tsx` (551) → `TeamsPage.tsx` (522) → `IncidentModals.tsx` (373, 5 modal).

### Area Paling Berisiko untuk Refactoring
1. **Pemecahan `DashboardContext`** — paling berdampak karena 17 konsumen + antrean offline + optimistic update + alert + `itemsRef`; risiko regressi sinkronisasi dan 401 handling tertinggi.
2. **`lib/store.ts` + `app/api/incidents/route.ts`** — logika konkurensi `FOR UPDATE`, idempotensi offline, dan tiga backend; perubahan kecil dapat memicu duplikasi atau kehilangan antrean.
3. **`lib/parser.ts`** — 25+ regex dengan many-case format pesan WA; tanpa fixture test, perubahan parser sangat mudah merusak ekstraksi tanggal/tiket.
4. **Token & override CSS global** — menyentuh seluruh tampilan dark/light tanpa visual regression test.
5. **Model tim & skema DB** — inkonsistensi `areaId` tim global vs FK/unique di SQL dan `saveTeam`.

### Informasi yang Tidak Dapat Diverifikasi dari Source
- Konfigurasi environment produksi aktual (nilai `STORAGE_BACKEND`, `DATA_NAMESPACE`, `DATABASE_URL`, `SESSION_SECRET`, `APP_PASSWORD`) dan apakah migration `001_init.sql` sudah diterapkan lengkap di Supabase produksi; `.env.local` ada secara lokal tetapi **tidak dibaca** untuk audit ini.
- Volume data produksi, performa ETag/query `listIncidentsForServer(null)` pada skala nyata, dan perilaku `localStorage` saat kuota penuh.
- Status deploy nyata di Vercel/FreeMilk, perilaku PWA/install prompt dan notifikasi browser di perangkat pengguna.
- Hasil `npm run typecheck` / `npm run build` serta perilaku runtime: sesuai batasan audit read-only, **tidak ada perintah build/test yang dijalankan**.
- Riwayat perubahan lokal yang tersimpan di `stash@{0}` (`components/Dashboard.tsx`, `lib/store.ts`, `penutup-2026.jpg`, `recap-2026.html`) tidak dijadikan dasar analisis; audit murni mengikuti `origin/main` = `e23edcb`.
