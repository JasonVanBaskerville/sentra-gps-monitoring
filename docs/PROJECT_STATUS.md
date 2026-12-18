# Status proyek SENTRA

## UAT produksi TC06 dan TC09 dengan formulir nyata

Audit produksi 15 Desember 2026. Pada 9e7a135f, audit log mencatat `custom p01` untuk notifikasi #19/#21 dan `custom p03` untuk #22, bertepatan dengan merah 09:30/11:00 WIB. Input khusus menghasilkan 11 sampel di koordinat operator dan delapan baseline. Engine mendeteksi late sejak 08:00 (90/180 menit). Payload HTTP historis dan tindakan pemilihan di browser tidak disimpan. Snapshot sebelum replay sudah berganti ke clock 09:00, kuning, simulator stopped. Bundle index-CsBKwJv7.js dan sw.js produksi cocok byte demi byte dengan dist lokal.

Pada versi 9e1f2257-8a60-4a7b-a0d2-0cd080bef4ae formulir menampilkan nama skenario di judul input dan penjelasan untuk Input khusus. Replay formulir produksi melalui browser dan D1 menghasilkan normal 09:20 hijau → outside 09:30 kuning → recovery 09:40 hijau, lalu normal 10:50 hijau → wrong_yard 11:00 kuning → recovery 11:10 hijau. TC08 idle dan TC10 signal_loss kuning. Vitest 106 lulus, typecheck dan build lulus.

Tanggal peninjauan: 15 Desember 2026.

## Audit UAT anomaly kuning menjadi merah

UAT manual melaporkan empat FAIL pada 15/12/2026 WIB: TC06 outside 10 menit
Aditya 09:30, TC08 idle 35 menit Bayu 10:45, TC09 wrong_yard 10 menit Citra
11:00, dan TC10 signal_loss 10 menit Dimas 14:00. Reproduksi API aktual dengan
payload, worker, timestamp dan durasi yang sama menghasilkan kuning untuk
keempat target. Delapan worker non-target menerima histori normal segar, 9/9
report tidak merah, dan tidak ada late finding pada target.

Source sebelumnya tidak mengekspos alasan agregasi atau usia histori per worker,
sehingga FAIL UAT tidak dapat dibedakan antara target finding, stale non-target,
histori event sebelumnya, dan summary merah. Pipeline kini mengembalikan
`dominant_finding`, `worker_diagnostics` dan `stale_non_target`; UI simulator
menampilkannya. Severity engine tidak diturunkan. Root cause spesifik dari sesi
UAT asli belum terverifikasi karena payload dan snapshot D1 pada saat FAIL tidak
tersedia. Regression lokal menutup kasus tanggal produksi dan isolasi baseline.

Deployment generator fix berhasil pada Worker `9e7a135f-46e2-42bf-8252-9f64c3d2e63c`.
Pascadeploy read-only mendapatkan root dan service worker HTTP 200, `/api/me`
tanpa sesi HTTP 401, snapshot DEMO merah dengan 2 aktif dari state UAT lama,
dan LIVE tanpa titik baru. Simulator production saat audit berada pada `stopped`, interval 1 menit,
probability 0.5 dan seed 42. Nilai ini hanya dibaca, bukan diubah deployment.

UAT berikutnya menemukan TC06 dan TC09 tetap merah saat koordinat eksplisit
diisi. Snapshot read-only membuktikan TC09 memiliki `late` merah valid karena
seluruh histori target berada di Cakung dan tidak pernah tiba di Marunda. Audit
source menemukan koordinat override diterapkan ke seluruh frame simulator,
termasuk titik kedatangan awal. Perbaikan mempertahankan titik awal yard untuk
`outside` dan `wrong_yard`, lalu menerapkan koordinat operator pada titik
kondisi target. TC08 dan TC10 tidak diubah.

Pascadeploy read-only masih melihat snapshot DEMO merah dengan active 2 karena
state UAT sebelumnya belum dinormalisasi. Simulator stopped dan LIVE tetap tanpa
titik baru. Exact TC06/TC09 produksi belum dijalankan ulang oleh agen karena
memerlukan sesi admin/UAT dan tindakan operator yang tidak tersedia dalam audit
read-only.

## Pembaruan audit latency

Recovery DEMO kembali HIJAU terverifikasi pada event #40. Pengguna melaporkan
sekitar 35 detik sampai notifikasi terlihat. Pengiriman backend hingga HTTP 201
memerlukan 181 ms sejak notifikasi dibuat. Pada empat transisi sebelumnya,
angka itu 67–144 ms. Jeda dominan terukur setelah penyedia menerima pesan dan
sebelum receipt kembali. Sumber spesifik di provider, jaringan atau OS belum
terisolasi. Pengukuran per transisi ada di `docs/TESTING.md`.

Versi produksi awal saat audit adalah `819610ab-3729-4050-81bb-490ad0426eab`.
Migrasi 0006 sudah diterapkan. Source dan service worker memuat telemetri HP,
jalur pengiriman setelah commit, serta urgency tinggi untuk transisi HIJAU.
Uji empat subscription mereproduksi batas lama tiga pengiriman per drain.
Perbaikan melanjutkan batch dengan batas waktu dan jumlah subrequest serta
memicu drain jika pembacaan snapshot menghasilkan evaluasi baru. Cron tetap
memulihkan sisa antrean. Kasus empat subscription ini terpisah dari sampel
direktur yang klaimnya selalu mulai dalam 27 ms.

Versi `5bc9d9b4-c616-4afb-8ea0-e2bd93055aab` berhasil dideploy dengan cron
setiap menit. Pemeriksaan pascadeploy mendapat HTTP 200 untuk SW dan 401 untuk
`/api/me` tanpa sesi. Vitest 101/101, typecheck Worker/web dan build dengan
Wrangler dry-run lulus. Playwright 14/14 lulus pada pengulangan satu worker.
Tiga siklus produksi selesai pada notifikasi #41–52. Seluruh 12 transisi
tercatat di HP melalui tombol operator. Rata-rata 28,468 detik, maksimum
158,850 detik, dan 9/12 di bawah 5 detik. Dua transisi pertama baru mencapai
SW setelah lebih dari 110 detik menurut timestamp HP. Pada #41, tahap lokal
hingga showNotification selesai juga memerlukan 22,908 detik. Belum ada bukti
penyebab spesifik keterlambatan sebelum SW. Status akhir DEMO HIJAU dan
simulator dijeda. Folder kerja tidak memiliki metadata Git untuk memeriksa
status, diff, atau riwayat commit.

Bagian berikut mempertahankan catatan historis Copilot sebelum audit ini.

## Ringkasan

MVP inti telah diimplementasikan pada source: dashboard, role, pipeline monitoring,
engine rule-based, simulator backend, D1 migrations, GPS ingestion LIVE, PWA dan
Web Push. Perbaikan skenario dan push terbaru sudah dideploy; cron tetap berjalan
di server dan simulator produksi dibiarkan `paused`. Perangkat fisik belum
diverifikasi ulang setelah deployment ini. Tidak tersedia backlog/roadmap formal
di folder kerja, sehingga persentase progres keseluruhan tidak dapat dihitung
objektif.

## Sudah ada di source

- Dashboard berbahasa Indonesia, tema terang/gelap, status dan detail/peta.
- Login, sesi cookie, RBAC, CSRF, rate limit, audit serta provisioning akun.
- Dataset DEMO/LIVE terpisah, migrasi dan seed DEMO sembilan personel.
- Engine rule-based, jadwal WIB, geofence, bukti anomali, ack/resolution,
  rekomendasi dan histori.
- Simulator manual/otomatis server-side, cron, interval, seed, pause/resume/reset.
- Skenario manual mengganti histori DEMO tanggal uji, memberi baseline normal
  kepada personel lain, otomatis menjeda simulator yang sedang berjalan, dan
  mengembalikan expected/actual, fase serta alasan dari backend.
- Preset skenario kini menghasilkan ambang default yang diminta: terlambat
  10/20 menit, keluar yard 10/20 menit dan GPS offline 10/20 menit diuji kuning/
  merah sesuai konfigurasi engine.
- Interval cron simulator kini membatasi frekuensi tick sesuai pilihan; reset
  memakai pukul 06.00 WIB pada tanggal berjalan. Batas latitude input lokasi
  diselaraskan dengan validasi server.
- GPS ingestion LIVE dengan token perangkat, validasi, idempotency dan rate limit.
- Manifest, service worker, subscription per sesi, VAPID, inbox, persistent
  outbox, retry cron, dan receipt service worker `received`/`displayed` per
  percobaan. Receipt bukan bukti pengguna melihat notifikasi.
- Push kuning/merah memakai urgency tinggi; status hijau tetap normal. Judul
  notifikasi memakai format `🟢 NORMAL - SENTRA DEMO` (dan padanan status lain).
  Perubahan hanya memengaruhi notifikasi baru; histori tidak ditulis ulang.
  Error pengiriman Worker
  dicatat dengan tahap, kelas dan pesan tersanitasi tanpa endpoint/token.
- Fallback HTML dan React Error Boundary untuk menghindari halaman kosong saat
  aplikasi gagal dimuat; status Push membedakan izin, service worker, subscription
  lokal dan subscription sesi yang tercatat server.
- Dokumen setup, pengguna, deployment, GPS, pengujian serta konteks pengembangan.
- Tes Playwright untuk login/PWA, viewport mobile/desktop dan kontrol simulator UI.

## Validasi lokal (15 Desember 2026)

- `npm test`: lulus, 100 tes.
- `npm run typecheck`: lulus untuk Worker dan web.
- `npm run build`: lulus, termasuk typecheck Worker/web, Vite production build
  dan Wrangler dry-run.
- `npm run setup`: berhasil menerapkan migrasi kelima `0005_push_receipts.sql`
  ke D1 lokal.
- `npm run e2e`: 14 tes lulus pada Chromium desktop dan mobile menggunakan
  Worker lokal. Runtime Wrangler lokal menolak compatibility flag produksi;
  E2E dijalankan dengan konfigurasi sementara lokal tanpa flag itu, lalu file
  konfigurasi dihapus. `wrangler.jsonc` produksi tidak diubah.
- Tes engine/API mencakup semua ambang yang diminta serta tiga siklus
  HIJAU→KUNING→MERAH→KUNING→HIJAU dan memeriksa summary, Inbox, serta outbox.
  Ini validasi backend lokal, bukan uji provider/HP produksi.
- Node 22.16.0 dari arsip resmi sementara digunakan; tidak dipasang global.

## Status produksi (15 Desember 2026)

- Worker aktif: https://sentra-monitoring.jasonchristiawan3.workers.dev.
- `npm run deploy` berhasil; versi Worker terbaru
  `57d22307-d6e0-4424-bf6f-c27bd2524cad` aktif. Cron `* * * * *` tetap
  terpasang.
- D1 `sentra-db` APAC memiliki lima migrasi tanpa yang tertunda. Migrasi kelima
  menambah receipt per percobaan dan mengubah fan-out baru agar cooldown tidak
  menunda atau menggugurkan event. Secret
  VAPID tersedia; hanya nama secret yang diperiksa, bukan nilainya, dan keys
  tidak dirotasi.
- Snapshot D1 read-only sebelum uji menunjukkan simulator `paused`, interval 1
  menit, 2 subscription, 28 delivery lama `failed`, 37 `accepted`, dan tidak
  ada queued/retry/sending (`changed_db=false`). Query setelah dua transisi
  mengonfirmasi status DEMO `yellow`, 1 anomali aktif, simulator `paused`, 2
  subscription, 0 delivery tertunda, serta tanpa perubahan D1.
- Pemeriksaan read-only lanjutan mengonfirmasi kondisi yang sama: `paused`,
  2 subscription, 37 `accepted`, 28 `failed`, tanpa queued/retry/sending;
  `changed_db=false`. Setelah tab Simulator GPS dibuka dan dimuat ulang, UI
  admin juga menampilkan `Dijeda` pada 07.59 WIB. Panel diagnosis menunjukkan
  pengiriman terakhir admin dan direktur `accepted` HTTP 201, masing-masing
  satu percobaan, tanpa receipt service worker baru. Ringkasan dashboard yang
  dimuat sebelumnya menunjukkan status `KRITIS` dan 9 anomali aktif; ini adalah
  kondisi awal yang belum diperiksa ulang lewat siklus produksi.
- Setelah deploy: `/`, `/manifest.webmanifest`, `/sw.js`, dan bundle JavaScript
  HTTP 200 dengan MIME sesuai; service worker produksi memuat kode receipt dan
  `showNotification()`. `/api/me` dan `/api/push/diagnostics` tanpa sesi menjawab
  401. Endpoint publik tetap sama.
- Reload Chrome sempat memperlihatkan latar abu-abu/fallback HTML, lalu tab
  berhasil memuat dashboard admin tanpa login ulang. Root, bundle JS, CSS, dan
  service worker produksi menjawab HTTP 200 dengan MIME sesuai; hash bundle
  sama dengan build lokal. Console pada halaman yang berhasil dimuat tidak
  menampilkan runtime error. Network untuk interval ketika halaman tampak
  kosong tidak tertangkap, jadi akar masalah reload belum terkonfirmasi dan
  belum ada dasar untuk mengubah kode atau redeploy.
- Dua transisi produksi DEMO setelah deployment terverifikasi: HIJAU sekitar
  08.05 WIB (0 anomali aktif, sembilan anomali lama ditutup oleh evaluasi
  engine), lalu KUNING sekitar 08.10 WIB (1 anomali aktif dari skenario `late`).
  Kedua event mendapat HTTP 201 dan receipt `received`/`displayed` untuk
  subscription admin dan direktur. Pengguna mengonfirmasi kedua notifikasi
  terlihat di HP terkunci. HTTP 201 dan receipt bukan bukti delivery fisik;
  konfirmasi layar berasal dari pengguna. Siklus tiga kali penuh belum selesai.
  Profil browser otomasi
  memiliki izin notifikasi `denied`; hasilnya bukan uji perangkat pengguna.
- Sebelum perbaikan, request push gagal sebagai `provider:TypeError` tanpa HTTP
  status. Akar masalah terkonfirmasi: `redirect: "error"` memerlukan
  compatibility flag `fetch_redirect_error` pada tanggal kompatibilitas Worker
  `2025-11-15`. Setelah flag dipasang dan Worker versi terbaru aktif, cron
  mengirim ulang keenam delivery tertunda dan seluruhnya menerima HTTP 201.
  Pesan error untuk kegagalan berikutnya kini dicatat setelah endpoint, URL,
  dan token disanitasi.
- Pengguna telah menyetujui uji produksi tiga siklus. Baru transisi awal
  HIJAU→KUNING yang selesai; status terakhir yang tampak pada dashboard adalah
  KUNING dengan 1 anomali aktif. Setelah tab pulih dari fallback, kontrol
  Simulator GPS belum berhasil dikendalikan melalui sesi otomatis ini, sehingga
  transisi MERAH→KUNING→HIJAU dan siklus berikutnya belum diuji. Jangan
  mengirim skenario lain sebelum status simulator di UI/D1 cocok dan pengguna
  memastikan HP direktur kembali tertutup serta terkunci.
- Simulator otomatis sempat dijeda saat uji manual, lalu dilanjutkan dari UI.
  Pemeriksaan D1 terbaru kini menunjukkan `paused`; audit terakhir mencatat
  `Simulator pause`. Status ini dibiarkan tanpa perubahan dalam tugas pengurutan
  judul notifikasi.
- Tes UI Playwright menguji kontrol simulator dan urutan manual hijau-kuning-
  merah-hijau di desktop/mobile dengan API fixture. Tes API mencakup cron,
  reset terisolasi dari LIVE, serta dua akun dengan transisi status. Skenario
  manual produksi di atas menggunakan dataset DEMO; tidak ada reset atau
  perubahan LIVE.
- Sinkronisasi dua sesi dan pengujian Android dilaporkan berhasil pengguna
  (rincian di bawah), tetapi tidak diamati independen dalam sesi ini. iPhone
  dilewati karena perangkat tidak tersedia.
- Belum ada perangkat/vendor GPS nyata yang terhubung. Endpoint kontrak LIVE ada,
  namun adapter vendor spesifik dan uji jaringan perangkat masih perlu dilakukan.
- AI opsional tidak diaktifkan; ringkasan saat ini menggunakan template rule-based.
- Tidak ada layanan berbayar yang diaktifkan; kuota/biaya perlu dipantau sebelum
  beban produksi meningkat.

## Uji manual produksi (bukti sesi dan laporan pengguna, diperbarui 15 Desember 2026)

Hasil perangkat berikut adalah laporan pengguna; hasil backend yang disebut di
bagian status produksi diamati melalui sesi ini:

- Chrome dapat membuka aplikasi dan tetap menampilkan halaman setelah reload;
  login admin serta direktur berhasil.
- Simulator manual menghasilkan status hijau, kuning dan merah. Simulator
  otomatis tetap berjalan setelah browser admin ditutup.
- Dashboard tersinkronisasi antara laptop dan HP; SENTRA berhasil diinstal pada
  Android.
- Uji notifikasi diterima HP; notifikasi kembali hijau diterima dan klik
  notifikasi membuka detail anomali.
- Setelah perbaikan compatibility flag, pengguna melaporkan push kuning, merah,
  dan hijau tampil ketika aplikasi tertutup dan layar terkunci. Kegagalan lama
  terjadi sebelum provider merespons; keenam retry produksi kini accepted HTTP
  201. Judul tanpa penanda warna sudah diperbaiki pada versi terbaru; hasil
  tampilan simbol berwarna belum dikonfirmasi.
- Instalasi iPhone dilewati karena pengguna tidak memiliki perangkat. Pengujian
  saat laptop pengembang dimatikan belum dilakukan.

## Belum terverifikasi / pekerjaan tersisa

- Akar masalah reload Chrome/Brave belum terkonfirmasi. Aset dan MIME produksi
  valid; perlu menangkap Console dan Network tepat saat fallback muncul.
- Selesaikan tiga siklus produksi yang telah disetujui. Dua transisi pertama
  HIJAU→KUNING sudah terverifikasi; lanjutkan hanya setelah simulator dipastikan
  `paused`, lalu verifikasi dashboard, Inbox, outbox, provider dan receipt pada
  setiap transisi. Minta konfirmasi pengguna untuk setiap notifikasi Android
  layar terkunci.
- Pengguna perlu menguji Android dengan SENTRA ditutup dan layar terkunci pada
  notifikasi berikutnya, lalu melaporkan apakah tampil. Penggunaan saat laptop
  pengembang dimatikan belum diuji secara fisik.
- Uji saat laptop pengembang dimatikan belum dilakukan; deployment production
  berjalan di Cloudflare, bukan di laptop, tetapi uji fisik tersebut belum
  dicatat.
- iPhone sengaja belum diuji karena perangkat tidak tersedia.

## Next steps

1. Tangkap Console/Network pada Chrome saat fallback reload muncul; hasil saat
   ini belum mengonfirmasi akar masalah dan tidak membenarkan redeploy.
2. Selesaikan tiga siklus produksi yang telah disetujui setelah status simulator
   dikonfirmasi `paused`; periksa outbox dan receipt per transisi, lalu minta
   pengguna mengonfirmasi tampilan Android.
3. Uji akses produksi dari HP ketika laptop pengembang dimatikan; catat hasil
   terpisah dari tes cron yang sudah berjalan saat browser ditutup.
4. Uji iPhone hanya jika perangkat tersedia; langkah ada di `docs/TESTING.md`.
5. Integrasikan gateway/vendor GPS menggunakan kontrak di `docs/API_GPS.md`;
   verifikasi jadwal, retensi dan persetujuan pengumpulan lokasi.
