<div align="center">

# SENTRA
### Smart Employee Tracking & Risk Alert

**Pantau kondisi operasional. Terima peringatan. Fokus pada keputusan.**

*GPS-based workforce monitoring & executive early warning system*

![Status](https://img.shields.io/badge/Status-MVP-176B55?style=flat-square)
![React](https://img.shields.io/badge/React-Frontend-149ECA?style=flat-square&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Cloudflare](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-Web%20Push-5145CD?style=flat-square)

[**Buka aplikasi SENTRA**](https://sentra-monitoring.jasonchristiawan3.workers.dev) · [Panduan pengguna](docs/PANDUAN_PENGGUNA.md) · [Status proyek](docs/PROJECT_STATUS.md)

</div>

---

## 🎯 Mengapa SENTRA?

Pengawasan personel di beberapa lokasi kerja membutuhkan informasi yang cepat, tetapi direktur tidak seharusnya terus-menerus memeriksa peta dan dashboard. SENTRA mengubah data GPS, jadwal kerja, dan geofence menjadi indikator operasional yang mudah dipahami serta peringatan yang dapat ditindaklanjuti.

SENTRA dikembangkan sebagai MVP untuk mendukung pengawasan berbasis pengecualian (*management by exception*): perhatian manajemen diarahkan pada kondisi yang membutuhkan keputusan.

## 🚦 Tiga indikator, satu keputusan

| Status | Makna | Tindakan direktur |
| :--- | :--- | :--- |
| 🟢 **NORMAL** | Tidak ada anomali aktif | Lanjutkan aktivitas rutin |
| 🟡 **PERHATIAN** | Kondisi memerlukan pemeriksaan | Buka detail dan konfirmasi |
| 🔴 **KRITIS** | Anomali prioritas tinggi | Segera periksa dan tindak lanjuti |

> Temuan sistem bersifat indikatif, bukan bukti pelanggaran. Keputusan terhadap personel tetap memerlukan verifikasi manusia.



## 🎬 Demonstrasi Produk

Lihat SENTRA beraksi — mulai dari simulasi GPS dan deteksi anomali hingga notifikasi waktu nyata (real-time) bagi para eksekutif.

[![Tonton Demonstrasi Produk SENTRA](https://img.youtube.com/vi/9ro92P_-9g4/hqdefault.jpg)](https://www.youtube.com/watch?v=9ro92P_-9g4)

[▶ Tonton demonstrasi lengkapnya di YouTube](https://www.youtube.com/watch?v=9ro92P_-9g4)

> Demonstrasi ini menggunakan data GPS simulasi.




## ✨ Fitur utama

| Fitur | Manfaat |
| :--- | :--- |
| Dashboard direktur | Ringkasan status, detail anomali dan lokasi GPS |
| Web Push & PWA | Peringatan pada perangkat yang mendukung push, termasuk ketika aplikasi ditutup, sesuai izin sistem |
| Simulator DEMO | Pengujian manual dan otomatis tanpa perangkat GPS fisik |
| Geofencing & jadwal | Evaluasi posisi terhadap lokasi penugasan dan waktu kerja |
| Ruang admin | Pengelolaan simulasi dan konfigurasi monitoring |
| API GPS LIVE | Jalur integrasi perangkat GPS perusahaan di masa depan |
| Audit log | Mendukung penelusuran aktivitas sistem |

## 🏗️ Cara kerja sistem

```mermaid
flowchart TD
    A[Simulator GPS DEMO] --> C[Cloudflare Worker]
    B[API GPS LIVE] --> C
    C --> D[Validasi dan rule engine]
    D --> E[(D1 Database)]
    D --> F[Status operasional]
    F --> G[Dashboard direktur]
    F --> H[Web Push]
    H --> I[Perangkat direktur]
```

Rule engine dapat berfungsi tanpa API AI berbayar. Aplikasi menggunakan infrastruktur cloud sehingga akses produksi tidak bergantung pada laptop pengembang.

## 🛠️ Technology stack

| Lapisan | Teknologi |
| :--- | :--- |
| Frontend | React, Vite, TypeScript, Tailwind CSS |
| Backend & hosting | Cloudflare Workers, Static Assets, Cron Triggers |
| Database | Cloudflare D1 |
| Peta | Leaflet, OpenStreetMap |
| Notifikasi | PWA, Service Worker, Web Push / VAPID |
| Testing | Vitest, Playwright |

## 📌 Status pengembangan

SENTRA merupakan MVP dengan simulator DEMO dan jalur API GPS LIVE. Integrasi perangkat GPS fisik, validasi lapangan, dan konsistensi notifikasi lintas perangkat masih perlu dikonfirmasi sebelum penggunaan operasional penuh. Lihat [status proyek](docs/PROJECT_STATUS.md) dan [hasil pengujian](docs/TESTING.md) untuk perkembangan terbaru.

## 🚀 Menjalankan secara lokal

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

## 🧪 Pengujian & validasi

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

## 📚 Dokumentasi

- [Panduan direktur dan admin](docs/PANDUAN_PENGGUNA.md)
- [Deploy Cloudflare](docs/DEPLOYMENT.md)
- [API integrasi GPS](docs/API_GPS.md)
- [Hasil dan skenario pengujian](docs/TESTING.md)
- [Status dan pekerjaan tersisa](docs/PROJECT_STATUS.md)
- [Konteks pengembangan](AGENTS.md)

---

## 👤 Pengembang

**Jason Christiawan** — Pengembangan solusi digital untuk monitoring operasional dan pengambilan keputusan manajemen.

<div align="center">

**SENTRA — From operational data to actionable alerts.**

</div>
