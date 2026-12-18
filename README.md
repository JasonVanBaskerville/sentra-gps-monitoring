# SENTRA

SENTRA (Smart Employee Tracking & Risk Alert) adalah MVP monitoring operasional
personel berbasis jadwal, geofence dan GPS. Aplikasi mencakup dashboard direktur,
ruang admin, simulator DEMO, API ingestion GPS LIVE, audit log, PWA dan Web Push.
Temuan bersifat indikatif dan memerlukan verifikasi manusia.

## Stack

React, Vite, TypeScript, Tailwind CSS, Cloudflare Workers, D1, Static Assets,
Cron Triggers, Leaflet/OpenStreetMap, Web Push/VAPID, Vitest dan Playwright.
Rule engine tetap berfungsi tanpa API AI.

## Menjalankan lokal

Persyaratan: Node.js `>=22.13.0`, npm, dan browser Chromium untuk E2E.

```powershell
npm ci
npm run setup
node scripts/vapid.mjs --subject mailto:admin@example.org --output .dev.vars.push
Copy-Item .dev.vars.push .dev.vars
```

`.dev.vars` berisi key privat lokal. Jangan commit atau membagikannya. Buat akun
lokal dengan environment proses (tidak ada akun/password default):

```powershell
$env:SENTRA_USERNAME = 'direktur'
$env:SENTRA_PASSWORD = 'ganti-dengan-password-kuat-minimal-14-karakter'
$env:SENTRA_ROLE = 'direktur'
npm run bootstrap
```

Ulangi bootstrap dengan username dan role `admin` untuk membuat akun admin.
Kemudian jalankan:

```powershell
npm run dev
```

Buka `http://localhost:8787`. Proses lokal memerlukan browser yang mendukung
service worker; push hanya bekerja bila VAPID dan izin browser tersedia.

## Validasi

```powershell
npm test
npm run typecheck
npm run build
npm run setup
npx playwright install chromium
npm run e2e
```

E2E memakai Worker lokal dan memerlukan migrasi D1 lokal. Detail dan checklist
perangkat ada di [docs/TESTING.md](docs/TESTING.md).

## Dokumentasi

- [Panduan direktur dan admin](docs/PANDUAN_PENGGUNA.md)
- [Deploy Cloudflare](docs/DEPLOYMENT.md)
- [API integrasi GPS](docs/API_GPS.md)
- [Hasil dan skenario pengujian](docs/TESTING.md)
- [Status dan pekerjaan tersisa](docs/PROJECT_STATUS.md)
- [Konteks pengembangan](AGENTS.md)
