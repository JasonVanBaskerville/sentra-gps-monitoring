# Deploy SENTRA ke Cloudflare

Panduan ini menyiapkan deployment dan provisioning. Periksa status deployment di
bawah untuk hasil aktual; konfigurasi repository saja bukan bukti deployment.

## Prasyarat

- Node.js `>=22.13.0`, npm dan akses akun Cloudflare.
- Nama Worker dan D1 mengikuti `wrangler.jsonc`; binding D1 bernama `DB`.
- Jangan aktifkan billing otomatis. Periksa kuota Cloudflare terkini pada akun
  sebelum menjalankan beban produksi.

## Buat D1 dan terapkan migrasi

```powershell
npm ci
npx wrangler login
npx wrangler d1 create sentra-db
```

Salin `database_id` dari hasil perintah ke `wrangler.jsonc` jika membuat database
baru. Jalankan migrasi pada database produksi:

```powershell
npx wrangler d1 migrations apply DB --remote
```

Migrasi menyertakan seed dataset DEMO. Buat akun satu per satu; pilih username
unik, password minimal 14 karakter, dan role `direktur` atau `admin`. Contoh
PowerShell (password tidak disimpan dalam source):

```powershell
$env:SENTRA_USERNAME = 'direktur'
$env:SENTRA_PASSWORD = 'masukkan-password-kuat'
$env:SENTRA_ROLE = 'direktur'
npm run bootstrap -- --remote
```

Ulangi dengan akun/role `admin`. Script melakukan hashing password sebelum
menulis ke D1. Jangan menaruh password dalam commit, ticket, atau log.

## Konfigurasi Web Push

Buat key pair:

```powershell
node scripts/vapid.mjs --subject mailto:admin@example.org --output .dev.vars.push
```

Masukkan setiap nilai yang dihasilkan sebagai secret Worker. Jalankan perintah
berikut satu per satu dan isi nilainya saat diminta:

```powershell
npx wrangler secret put VAPID_SUBJECT
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
```

Private key hanya untuk Worker. Jangan commit file hasil generator atau salin
private key ke frontend. Untuk pengembangan lokal, salin file hasil generator
ke `.dev.vars`; file tersebut diabaikan Git.

## Deploy dan provisioning perangkat

```powershell
npm run typecheck
npm test
npm run build
npm run deploy
```

`wrangler.jsonc` mengaktifkan workers.dev dan cron setiap menit. Setelah deploy,
gunakan URL yang diberikan Wrangler. Pastikan migrasi, login kedua role,
dashboard, scheduled trigger dan push diuji pada lingkungan tersebut.

Untuk mendaftarkan perangkat GPS LIVE, buat token acak minimal 32 karakter dan
simpan dengan aman. Daftarkan hash token ke D1:

```powershell
$env:SENTRA_DEVICE_TOKEN = 'token-acak-minimal-32-karakter'
$env:SENTRA_WORKER_ID = 'id-personel-yang-sudah-ada'
$env:SENTRA_DEVICE_ID = 'id-perangkat'
npm run device -- --remote
```

Kirim posisi ke endpoint HTTPS `/api/gps/ingest` menggunakan token yang sama
sebagai Bearer. Lihat [API_GPS.md](API_GPS.md) untuk payload, validasi dan batas
permintaan. Jangan memasukkan token perangkat ke URL.

## Lokal

Untuk lokal, jalankan `npm run setup`, buat akun tanpa `--remote`, siapkan
`.dev.vars` bila menguji push, lalu jalankan `npm run dev`. Migrasi lokal dan
database remote terpisah. `npm run build` adalah dry-run; ia tidak menerbitkan
aplikasi.

## Status deployment (15 Desember 2026)

- Worker aktif di https://sentra-monitoring.jasonchristiawan3.workers.dev.
  `npm run deploy` berhasil; versi aktif
  `57d22307-d6e0-4424-bf6f-c27bd2524cad`.
- D1 produksi `sentra-db` berada di APAC; migrasi kelima
  `0005_push_receipts.sql` diterapkan dan `wrangler d1 migrations list --remote`
  mengonfirmasi tidak ada migrasi tertunda. Migrasi ini menambah kolom receipt
  pada percobaan push dan mengganti fan-out baru agar event tidak ditunda atau
  dibatalkan karena cooldown. D1 tidak di-reset.
- Secret `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, dan `VAPID_PRIVATE_KEY` tersedia
  pada Worker. Nilai secret tidak dibaca atau dicatat.
- Secret tidak dirotasi. Query D1 read-only menunjukkan simulator `paused`,
  interval 1 menit, 2 subscription, 28 delivery lama `failed`, 37 `accepted`,
  tanpa queued/retry/sending. Query tidak menulis data (`changed_db=false`).
- Cron `* * * * *` tetap terpasang; keluaran deployment mengonfirmasi jadwal.
  Simulator produksi dibiarkan `paused`; tidak ada reset atau perubahan dataset
  LIVE dalam tugas ini. Skenario manual yang berjalan melalui API kini akan
  menjeda otomatis simulator.
- Endpoint `/`, `/manifest.webmanifest`, `/sw.js`, dan bundle JavaScript produksi
  menjawab HTTP 200 dengan MIME sesuai. Service worker menyertakan receipt push
  dan `showNotification()`. `/api/me` serta `/api/push/diagnostics` tanpa sesi
  menjawab 401 sesuai autentikasi.
- Penyebab kegagalan delivery push `provider:TypeError` adalah flag
  `fetch_redirect_error` yang belum terpasang untuk `redirect: "error"`.
  Setelah flag dideploy, enam retry menerima HTTP 201. Pengguna melaporkan
  notifikasi terlihat saat aplikasi tertutup/layar terkunci. Judul baru
  berformat `🟢 NORMAL - SENTRA DEMO` dan padanannya. Dua transisi DEMO pasca
  deployment (HIJAU sekitar 08.05, KUNING sekitar 08.10 WIB) menghasilkan HTTP
  201 dan receipt `received`/`displayed` pada subscription admin dan direktur;
  pengguna mengonfirmasi keduanya terlihat pada HP terkunci.
- Reload Chrome sempat menunjukkan fallback awal/latar abu-abu, lalu dashboard
  admin pulih tanpa login. Root, JS, CSS, dan SW semuanya HTTP 200 dengan MIME
  sesuai; hash JS cocok dengan build lokal. Console pada halaman pulih tidak
  menunjukkan runtime error. Network saat gejala terjadi tidak tertangkap, jadi
  akar masalah belum terbukti dan tidak ada perubahan kode/redeploy baru.
- Diagnosis admin menampilkan antrean, status provider, percobaan, dan receipt
  service worker per subscription. `accepted` tidak disamakan dengan
  `received`/`displayed`; keduanya juga bukan bukti pengguna melihat notifikasi.
- Tes API lokal mencakup seluruh ambang default dan tiga siklus
  hijau-kuning-merah-kuning-hijau, dengan Inbox/outbox tiap transisi. E2E lokal
  lulus 14 tes pada Chromium desktop/mobile menggunakan Worker lokal. Uji tiga
  siklus produksi belum selesai: baru transisi HIJAU→KUNING yang terverifikasi;
  status dashboard terakhir KUNING. Pengguna telah menyetujui uji lanjutan,
  tetapi simulator perlu dipastikan `paused` dan HP direktur tertutup/terkunci
  sebelum transisi berikutnya.
- Tidak ada layanan berbayar yang diaktifkan.
