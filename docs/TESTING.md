# Pengujian SENTRA

## UAT produksi TC06 dan TC09 dengan formulir nyata

Audit produksi 15 Desember 2026. Pada 9e7a135f, audit log mencatat `custom p01` untuk notifikasi #19/#21 dan `custom p03` untuk #22, bertepatan dengan merah 09:30/11:00 WIB. Input khusus menghasilkan 11 sampel di koordinat operator dan delapan baseline. Engine mendeteksi late sejak 08:00 (90/180 menit). Payload HTTP historis dan tindakan pemilihan di browser tidak disimpan. Snapshot sebelum replay sudah berganti ke clock 09:00, kuning, simulator stopped. Bundle index-CsBKwJv7.js dan sw.js produksi cocok byte demi byte dengan dist lokal.

Pada versi 9e1f2257-8a60-4a7b-a0d2-0cd080bef4ae formulir menampilkan nama skenario di judul input dan penjelasan untuk Input khusus. Replay formulir produksi melalui browser dan D1 menghasilkan normal 09:20 hijau → outside 09:30 kuning → recovery 09:40 hijau, lalu normal 10:50 hijau → wrong_yard 11:00 kuning → recovery 11:10 hijau. TC08 idle dan TC10 signal_loss kuning. Vitest 106 lulus, typecheck dan build lulus.

Histori target dari endpoint monitoring/detail setelah setiap submit. Speed efektif dihitung ulang dengan rumus engine terhadap sampel valid sebelumnya, setelah mengurangi kedua akurasi. Semua titik masuk shift, urutan naik, jumlah D1 sama dengan generator (12 target + 8 baseline). Tidak ada penolakan kualitas atau kehilangan melalui deduplikasi. Gap perjalanan 12 menit memisahkan segmen durasi, sementara kedatangan diperiksa sepanjang histori valid. Sampel kondisi TC09 mencakup 10 menit setelah perjalanan.

| Worker | WIB | Koordinat | Jarak yard (m) | Akurasi (m) | Input km/j | Efektif km/j | Evaluasi |
|---|---|---|---:|---:|---:|---:|---|
| p01 | 09:18 | -6.174, 106.948 | 0.0 | 5 | 5 | awal | valid |
| p01 | 09:20 | -6.177, 106.948 | 333.6 | 5 | 5 | 9.71 | valid |
| p01 | 09:21 | -6.177, 106.948 | 333.6 | 5 | 5 | 0.00 | valid |
| p01 | 09:22 | -6.177, 106.948 | 333.6 | 5 | 5 | 0.00 | valid |
| p01 | 09:23 | -6.177, 106.948 | 333.6 | 5 | 5 | 0.00 | valid |
| p01 | 09:24 | -6.177, 106.948 | 333.6 | 5 | 5 | 0.00 | valid |
| p01 | 09:25 | -6.177, 106.948 | 333.6 | 5 | 5 | 0.00 | valid |
| p01 | 09:26 | -6.177, 106.948 | 333.6 | 5 | 5 | 0.00 | valid |
| p01 | 09:27 | -6.177, 106.948 | 333.6 | 5 | 5 | 0.00 | valid |
| p01 | 09:28 | -6.177, 106.948 | 333.6 | 5 | 5 | 0.00 | valid |
| p01 | 09:29 | -6.177, 106.948 | 333.6 | 5 | 5 | 0.00 | valid |
| p01 | 09:30 | -6.177, 106.948 | 333.6 | 5 | 5 | 0.00 | valid |
| p03 | 10:38 | -6.1068, 106.962 | 0.0 | 5 | 5 | awal | valid |
| p03 | 10:50 | -6.174, 106.948 | 7630.9 | 5 | 5 | 38.10 | valid |
| p03 | 10:51 | -6.174, 106.948 | 7630.9 | 5 | 5 | 0.00 | valid |
| p03 | 10:52 | -6.174, 106.948 | 7630.9 | 5 | 5 | 0.00 | valid |
| p03 | 10:53 | -6.174, 106.948 | 7630.9 | 5 | 5 | 0.00 | valid |
| p03 | 10:54 | -6.174, 106.948 | 7630.9 | 5 | 5 | 0.00 | valid |
| p03 | 10:55 | -6.174, 106.948 | 7630.9 | 5 | 5 | 0.00 | valid |
| p03 | 10:56 | -6.174, 106.948 | 7630.9 | 5 | 5 | 0.00 | valid |
| p03 | 10:57 | -6.174, 106.948 | 7630.9 | 5 | 5 | 0.00 | valid |
| p03 | 10:58 | -6.174, 106.948 | 7630.9 | 5 | 5 | 0.00 | valid |
| p03 | 10:59 | -6.174, 106.948 | 7630.9 | 5 | 5 | 0.00 | valid |
| p03 | 11:00 | -6.174, 106.948 | 7630.9 | 5 | 5 | 0.00 | valid |

Push replay subscription direktur #4: TC06 (#32) 205 ms awal pipeline hingga accepted, lalu 9442 ms hingga receipt displayed di server. TC09 (#34) 200 ms dan 8456 ms. Subscription #3 belum mengembalikan receipt pada pembacaan. Angka fisik 15 dan 5 detik berasal dari operator pada run lama. Pemetaan HP ke subscription historis belum dikonfirmasi. Jalur push tidak diubah.

## Pengukuran produksi 15 Desember 2026

Sampel berikut berasal dari D1 produksi, dataset DEMO dan akun direktur. Waktu
dalam milidetik. Titik nol adalah `notifications.created_at`, yang diambil saat
Worker menyiapkan statement INSERT sebelum commit. Kolom kirim mencakup klaim,
enkripsi dan respons HTTP 201. Kedua kolom receipt memakai jam server dan
mencakup perjalanan balik dari HP.

| ID | Warna | Mulai klaim | Klaim ke selesai kirim | Receipt received sejak nol | Receipt displayed sejak nol |
|---:|---|---:|---:|---:|---:|
| 35 | HIJAU | 16 | 87 | 60994 | 61114 |
| 36 | KUNING | 16 | 128 | 141305 | 141384 |
| 38 | MERAH | 14 | 53 | 114648 | 114734 |
| 39 | KUNING | 12 | 105 | 39756 | 39851 |
| 40 | HIJAU | 27 | 154 | 43185 | 43639 |

Empat event pertama memiliki rata-rata receipt displayed 89,271 detik,
maksimum 141,384 detik dan 0/4 di bawah 5 detik. Waktu tampil fisik per event
tidak tersedia. ID 40 terjadi sesudah migrasi 0006 dan sebelum perbaikan
batch lanjutan. Pipeline sampai pembuatan notifikasi 115 ms. Selisih jam HP
saat menerima push dan jam server saat membuat notifikasi 42.700 ms, termasuk
kemungkinan selisih jam kedua perangkat. Di HP sendiri, dari event push hingga
`showNotification()` selesai 1.395 ms. Pengguna melaporkan sekitar 35 detik
hingga terlihat saat uji recovery. Untuk sampel fisik tunggal itu, rata-rata
dan maksimum sekitar 35 detik, 0/1 di bawah 5 detik.

Untuk tiga siklus, jalankan `node scripts/test-push-cycles.mjs`. Mulai saat
simulator DEMO dijeda dan HIJAU. Masuk sebagai admin di Chromium yang dibuka.
Tutup aplikasi di HP, kunci layar dan catat jaringan. Panel di laptop mengirim
skenario berikut setelah operator mencatat hasil sebelumnya. Nilai observed_ms
mencakup waktu reaksi operator dari awal request hingga tombol ditekan. Tombol
lewati mencatat observasi kosong. Persentase memakai seluruh 12 transisi,
sedangkan rata-rata dan maksimum memakai observasi yang terlihat. Cocokkan
urutan warna dengan ID D1 untuk membedakan retry dari event baru.

### Tiga siklus sesudah deployment 5bc9d9b4

Seluruh angka berikut dalam ms. Pipeline diukur dari awal pemrosesan event
sampai statement notifikasi dibuat. Antre dan kirim memakai jam server,
seperti tabel baseline. Kolom SW diterima memakai jam HP dikurangi waktu
pembuatan notifikasi di server, sehingga mengandung offset jam. Kolom tampil
SW mengukur durasi lokal dari event push sampai selesai showNotification.
Ack tampil adalah waktu dari pembuatan notifikasi hingga receipt displayed di
server. Kolom fisik berasal dari tombol operator dan mencakup waktu reaksinya.

| Siklus | ID | Status | Pipeline | Antre | Kirim | SW diterima | Tampil SW | Ack tampil | Fisik |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | 41 | KUNING | 33 | 60 | 146 | 113622 | 22908 | 137710 | 140929 |
| 1 | 42 | MERAH | 48 | 63 | 153 | 151662 | 2426 | 153675 | 158850 |
| 1 | 43 | KUNING | 40 | 61 | 188 | 2600 | 1854 | 4058 | 11501 |
| 1 | 44 | HIJAU | 95 | 68 | 245 | 907 | 215 | 687 | 3464 |
| 2 | 45 | KUNING | 100 | 69 | 213 | 1075 | 152 | 802 | 3432 |
| 2 | 46 | MERAH | 93 | 67 | 209 | 1171 | 180 | 908 | 4548 |
| 2 | 47 | KUNING | 99 | 69 | 198 | 860 | 106 | 538 | 2850 |
| 2 | 48 | HIJAU | 105 | 67 | 171 | 857 | 154 | 592 | 2931 |
| 3 | 49 | KUNING | 99 | 66 | 176 | 890 | 207 | 674 | 3149 |
| 3 | 50 | MERAH | 142 | 69 | 161 | 1035 | 119 | 712 | 3699 |
| 3 | 51 | KUNING | 98 | 67 | 147 | 1278 | 127 | 958 | 3267 |
| 3 | 52 | HIJAU | 94 | 68 | 155 | 813 | 279 | 650 | 2999 |

12/12 mencatat HTTP 201 dalam satu percobaan, receipt received/displayed
dan klik operator. Prosedur meminta aplikasi ditutup dan layar dikunci.
Jenis jaringan dan kondisi layar sepanjang pengujian belum dikonfirmasi terpisah.
Fisik rata-rata 28,468 detik, maksimum 158,850 detik, 9/12 (75%) kurang
dari 5 detik. Satu receipt tampil (#43) kembali dalam 4,058 detik sementara
operator mencatat 11,501 detik. Hasil fisik dan receipt dihitung terpisah.
Setelah siklus ketiga, D1 mengonfirmasi DEMO HIJAU dan simulator dijeda.

Regresi audit ini lulus 101/101 Vitest, termasuk tes empat perangkat yang
sebelumnya hanya mengirim tiga. Typecheck Worker/web dan build dengan dry-run
Wrangler lulus. Playwright selesai 14/14 memakai satu worker dan konfigurasi
lokal tanpa flag produksi. Percobaan awal dengan dua worker lulus 13/14,
dengan kegagalan pada tes layout login mobile.

## Audit UAT TC06/TC08/TC09/TC10

UAT melaporkan outside 10 menit Aditya 09:30, idle 35 menit Bayu 10:45,
wrong_yard 10 menit Citra 11:00, dan signal_loss 10 menit Dimas 14:00 sebagai
expected kuning tetapi actual merah pada 15/12/2026 WIB. Reproduksi API dengan
empat worker dan timestamp yang sama lulus. Histori target sesuai skenario,
delapan worker lain mendapat titik normal pada waktu evaluasi, seluruh 9 report
memiliki status non-merah, dan target finding dominan kuning.

Perubahan diagnosis menambahkan ke hasil simulator manual:

- `dominant_finding` berisi code, severity, since dan reason.
- `worker_diagnostics` berisi status, phase, finding ringkas, sample count,
  latest sample timestamp dan usia sampel dalam menit untuk setiap worker.
- `stale_non_target` berisi worker non-target dengan sampel lebih tua dari
  `stale_yellow_min`.

UI menampilkan finding dominan dan peringatan baseline non-target stale. Ini
membedakan bug engine/generator dari agregasi status atau histori sesi UAT.
Histori yang terhapus dan dibuat ulang tetap hanya DEMO pada manual event.

### Bukti UAT exact payload

Snapshot produksi read-only membuktikan TC09 actual merah karena `late` merah
sejak 08:00 WIB pada p03, dengan `wrong_yard` kuning sejak 10:50 WIB. Semua
histori p03 pada 10:50–11:00 berada di `-6.174,106.948` (Cakung), sedangkan
schedule p03 menunjuk Marunda. Karena tidak ada titik tiba di Marunda, engine
memenuhi rule `late`; severity merah valid.

Root cause TC06 dan TC09 adalah generator override koordinat. Sebelum perbaikan,
latitude/longitude operator menggantikan koordinat seluruh frame, termasuk
sampel yard awal. Source kini mempertahankan sampel awal yard dan menerapkan
koordinat eksplisit mulai kondisi target. Payload exact yang diuji lokal:

```json
{"scenario":"outside","worker_id":"p01","now":"2026-12-15T09:30:00+07:00","yard_id":"cakung","latitude":-6.177,"longitude":106.948,"speed":5,"accuracy":5,"duration_minutes":10,"connected":true,"permitted":false}
{"scenario":"wrong_yard","worker_id":"p03","now":"2026-12-15T11:00:00+07:00","yard_id":"marunda","latitude":-6.174,"longitude":106.948,"speed":5,"accuracy":5,"duration_minutes":10,"connected":true,"permitted":false}
```

Deployment audit ini berhasil pada 15/12/2026 dengan Worker version
`9e7a135f-46e2-42bf-8252-9f64c3d2e63c` (menggantikan
`23e19534-2e7f-4c3e-83ad-7ba276b95845`). Root dan `sw.js` HTTP 200,
`/api/me` tanpa sesi HTTP 401, snapshot DEMO hijau dengan 0 aktif, simulator
production `stopped`, dan query read-only tidak menulis D1. LIVE tracking
points tetap 0. Nilai simulator existing saat audit adalah interval 1 menit,
probability 0.5, seed 42 dan tidak diubah oleh deployment.

## Perintah otomatis

Prasyarat: Node.js `>=22.13.0`, `npm ci`; untuk E2E, Chromium Playwright.

```powershell
npm run setup
npm test
npm run typecheck
npm run build
npx playwright install chromium
npm run e2e
```

E2E menjalankan Worker lokal (port 8787) dan mengecek layar masuk, manifest/PWA,
service worker, overflow horizontal, serta alur simulator UI dengan API fixture
pada viewport desktop dan mobile.
Migrasi lokal diperlukan agar Worker memiliki skema D1. Variabel
`PLAYWRIGHT_BASE_URL` dapat menunjuk ke instance uji yang sudah berjalan;
instance tersebut harus memakai data uji, bukan data produksi.

## Tes yang tersedia

- `tests/engine.test.ts`: waktu WIB, jadwal, geofence, stale GPS, kualitas data,
  ETA sederhana, anomali, agregasi dan skenario simulator, termasuk ambang
  kuning/merah untuk durasi 10/20 menit.
- `tests/api.test.ts`: autentikasi, role, CSRF, isolasi DEMO/LIVE, ingestion,
  duplikasi, rate limit, persistensi, skenario DEMO melalui API, auto-pause
  simulator, tiga siklus transisi status, outbox, interval simulator, reset jam
  WIB dan cron.
- `tests/push.test.ts`: validasi subscription, VAPID, enqueue/dedup, urgency
  status, TTL, retry/error diagnosis, pencabutan perangkat, receipt service
  worker dan perilaku notifikasi/klik.
- Konfigurasi Worker harus mempertahankan compatibility flag
  `fetch_redirect_error`; tanpa flag ini, `redirect: "error"` menolak request
  sebelum dikirim pada compatibility date yang lebih lama.
- `tests/push-ui.test.ts`: pesan UI untuk izin browser, kegagalan provider dan
  pesan server.
- `e2e/smoke.spec.ts`: login, PWA dan layout responsif.
- Tes smoke juga memeriksa fallback jika modul gagal dimuat, Error Boundary,
  kegagalan pemeriksaan sesi dan pesan saat izin notifikasi diblokir.
- `e2e/simulator.spec.ts`: kontrol simulator serta skenario manual pada desktop
  dan mobile. API pada tes UI ini menggunakan fixture; kebenaran pipeline tetap
  diuji oleh tes API.

Tes unit menggunakan SQLite lokal sebagai adapter untuk menguji handler/pipeline;
tes tersebut bukan bukti perilaku produksi Cloudflare. E2E browser juga tidak
menggantikan uji pada perangkat fisik.

## Checklist manual staging

- [ ] Login sebagai direktur dan admin; pastikan direktur tidak dapat membuka
  fungsi admin dan logout mencabut sesi.
- [ ] Ubah dataset DEMO/LIVE dan pastikan histori/anomali tidak tercampur.
- [ ] Jalankan skenario normal → kuning → merah → kembali normal; acknowledgement
  tidak menyelesaikan temuan.
- [ ] Verifikasi default DEMO: belum berangkat dan risiko terlambat kuning;
  keterlambatan 10 menit kuning/20 menit merah; keluar yard 10/20 menit
  kuning/merah; diam 35 menit kuning; salah yard 10 menit kuning; GPS offline
  10/20 menit kuning/merah; recovery terverifikasi hijau. Baca expected, actual,
  fase, dan alasan pada hasil UI.
- [ ] Start, pause, resume, stop, reset simulator; tutup browser lalu pastikan
  cron tetap memproses DEMO. Pengiriman skenario manual saat otomatis berjalan
  harus menjeda simulator terlebih dahulu.
- [ ] Provision satu perangkat uji; kirim payload GPS valid, duplikat, invalid,
  luar shift dan melebihi rate limit.
- [ ] Daftarkan subscription push, uji HIJAU/KUNING/MERAH, cek status per
  perangkat (outbox, HTTP/provider, receipt service worker) dan klik notifikasi.
  Ingat `accepted` bukan bukti notifikasi tampil.
- [ ] Pastikan delivery produksi memiliki HTTP 2xx; `provider:TypeError` dengan
  HTTP status kosong berarti request tidak mencapai provider.
- [ ] Pada halaman Notifikasi, pastikan status izin, service worker, subscription
  browser dan subscription server sesuai kondisi perangkat.
- [ ] Periksa tampilan mobile, peta/atribusi OpenStreetMap, tema, instalasi PWA
  dan izin notifikasi.
- [ ] Pastikan lokasi aktual tidak masuk di luar shift dan retensi membersihkan
  titik lama.

## Checklist perangkat fisik

Lakukan hanya pada akun/data uji dan jaringan yang diizinkan.

- **Android**: Chrome HTTPS; install/izin notifikasi; kirim push percobaan; uji
  layar terkunci, perubahan jaringan Wi-Fi ↔ seluler, buka detail dari push.
- **iPhone/iPad**: Safari iOS/iPadOS 16.4+; Add to Home Screen; buka dari ikon;
  aktifkan izin melalui tombol aplikasi; uji push saat app tidak aktif, Fokus,
  perubahan jaringan dan tautan notifikasi.
- **Laptop**: Chrome/Edge/Firefox yang mendukung Push; profil browser berbeda;
  uji install PWA, izin, push, refresh/session logout dan perubahan jaringan.

Catat versi OS/browser, waktu WIB, jaringan, status izin, hasil inbox, status
provider dan apakah notifikasi benar-benar terlihat. Pengujian fisik belum
dianggap lulus sebelum bukti hasil dicatat.

## Hasil manual produksi (bukti sesi dan laporan pengguna, diperbarui 15 Desember 2026)

Hasil backend berikut diamati melalui sesi produksi; uji perangkat tetap
dibedakan dari hasil API/provider:

- HIJAU sekitar 08.05 WIB: engine menghasilkan 0 anomali aktif dan menutup
  sembilan temuan lama. KUNING sekitar 08.10 WIB: skenario `late` menghasilkan
  1 anomali aktif. Kedua transisi tercatat pada dashboard/engine.
- Untuk tiap transisi, provider menerima push HTTP 201 pada subscription admin
  dan direktur; keempat delivery memiliki receipt `received` dan `displayed`.
  Pengguna mengonfirmasi notifikasi HIJAU dan KUNING terlihat pada HP terkunci.
  HTTP 201/receipt tidak dianggap bukti fisik.
- Tiga rangkaian HIJAU→KUNING→MERAH→KUNING→HIJAU belum selesai; status terakhir
  yang terlihat adalah KUNING. Lanjutkan hanya setelah simulator dipastikan
  `paused` dan HP direktur kembali tertutup/terkunci.
- Reload Chrome sempat menampilkan latar abu-abu/fallback awal, lalu dashboard
  admin kembali tanpa login. Root, bundle JS, CSS, dan SW menjawab HTTP 200
  dengan MIME sesuai; bundle cocok dengan build lokal. Console halaman yang
  pulih tidak menunjukkan runtime error; request Network saat gejala terjadi
  belum tertangkap, jadi akar penyebab masih terbuka.
- **Lulus menurut pengguna**: Chrome buka/reload, login admin/direktur, simulator
  manual hijau-kuning-merah, simulator otomatis berjalan setelah browser admin
  ditutup, sinkronisasi laptop-HP, instalasi Android, push percobaan dan transisi
  kembali hijau, klik notifikasi membuka detail anomali, serta push kuning/merah/
  hijau tampil di Android saat aplikasi tertutup dan layar terkunci.
- Pengguna melaporkan judul notifikasi sebelumnya tidak memiliki pembeda warna;
  versi terbaru menempatkan simbol dan status di depan, misalnya `🟢 NORMAL -
  SENTRA DEMO`. Format baru berlaku untuk notifikasi berikutnya dan belum
  diverifikasi pada push fisik setelah perubahan.
- **Belum diuji**: aplikasi saat laptop pengembang dimatikan.
- **Dilewati**: instalasi iPhone karena perangkat tidak tersedia.

## Status validasi

Hasil lokal pada 15 Desember 2026:

- `npm test`: lulus, 100 tes.
- `npm run typecheck`: lulus untuk Worker dan web.
- `npm run build`: lulus typecheck, Vite production build dan Wrangler dry-run.
- `npm run setup`: migrasi kelima berhasil diterapkan pada D1 lokal.
- E2E: 14/14 lulus Chromium desktop/mobile terhadap Worker lokal dengan
  konfigurasi test sementara. Perintah standar `npm run e2e` tidak dapat
  menyalakan Worker karena Wrangler lokal menolak compatibility flag produksi;
  konfigurasi test sementara tanpa flag tersebut dihapus setelah pengujian.
- Tes API lokal mencakup ambang yang diminta dan tiga siklus
  HIJAU→KUNING→MERAH→KUNING→HIJAU; Inbox/outbox diperiksa per transisi. Ini
  bukan pengiriman provider atau uji dua sesi produksi.
- Deployment `57d22307-d6e0-4424-bf6f-c27bd2524cad` aktif. Lima migrasi D1
  remote sudah diterapkan. Aset root, manifest, service worker dan bundle JS
  HTTP 200 dengan MIME sesuai; `/api/me` dan diagnosis push tanpa sesi HTTP 401.
- Query D1 read-only: simulator `paused`, 2 subscription, 28 delivery lama
  `failed`, 37 `accepted`, tidak ada queued/retry/sending. Query tidak menulis
  (`changed_db=false`); D1 tidak di-reset dan VAPID tidak dirotasi.
- Pemeriksaan lanjutan mengonfirmasi status D1 `paused` dan UI Simulator GPS
  admin `Dijeda` pada 07.59 WIB. Panel diagnosis menunjukkan delivery terakhir
  admin dan direktur accepted HTTP 201, satu percobaan masing-masing, tanpa
  receipt service worker baru.
- Validasi lokal dijalankan ulang: `npm test` lulus 100 tes; `npm run build`
  lulus typecheck Worker/web, Vite production build dan Wrangler dry-run.
- Siklus produksi tiga kali belum dijalankan. Transisi lanjutan belum dikirim
  karena kontrol Simulator GPS belum dapat dikendalikan pada sesi browser ini.

## Validasi perbaikan skenario dan push

Tes lokal tidak mengubah atau mengirim data produksi. Untuk uji fisik baru,
lihat [Checklist perangkat fisik](#checklist-perangkat-fisik); jangan samakan
hasil API/provider dengan tampilan notifikasi sistem.
