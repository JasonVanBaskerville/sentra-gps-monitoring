# SENTRA — Testing Context

## UAT produksi TC06 dan TC09 dengan formulir nyata

Audit produksi 15 Desember 2026. Pada 9e7a135f, audit log mencatat `custom p01` untuk notifikasi #19/#21 dan `custom p03` untuk #22, bertepatan dengan merah 09:30/11:00 WIB. Input khusus menghasilkan 11 sampel di koordinat operator dan delapan baseline. Engine mendeteksi late sejak 08:00 (90/180 menit). Payload HTTP historis dan tindakan pemilihan di browser tidak disimpan. Snapshot sebelum replay sudah berganti ke clock 09:00, kuning, simulator stopped. Bundle index-CsBKwJv7.js dan sw.js produksi cocok byte demi byte dengan dist lokal.

Pada versi 9e1f2257-8a60-4a7b-a0d2-0cd080bef4ae formulir menampilkan nama skenario di judul input dan penjelasan untuk Input khusus. Replay formulir produksi melalui browser dan D1 menghasilkan normal 09:20 hijau → outside 09:30 kuning → recovery 09:40 hijau, lalu normal 10:50 hijau → wrong_yard 11:00 kuning → recovery 11:10 hijau. TC08 idle dan TC10 signal_loss kuning. Vitest 106 lulus, typecheck dan build lulus.

Dokumen ini adalah snapshot source aktual untuk analisis AI eksternal. Dataset
DEMO dan LIVE terisolasi. Nilai DEMO di bawah berasal dari `migrations/0003_demo.sql`.
Waktu absolut memakai Unix milliseconds UTC. Jadwal dan tampilan memakai WIB
(UTC+7). Nama personel DEMO adalah data sintetis untuk pengujian.

## 1. Arsitektur dan fitur aktual

- `web/`: React, Vite, TypeScript, Tailwind, Leaflet, PWA dan service worker.
- `worker/`: Cloudflare Worker REST API, cookie session, RBAC `admin`/`direktur`, CSRF, rate limit, audit, rule engine, pipeline bersama, simulator DEMO, ingestion GPS LIVE, D1 dan Web Push/VAPID.
- `migrations/`: schema D1 untuk users, sessions, workers, sites, geofences, schedules, tracking points, rules, anomalies, snapshots, simulator, push subscriptions, notifications, persistent outbox, attempts dan receipts.
- Backend menentukan severity dan status. Temuan GPS adalah indikasi untuk review manusia.
- PWA menerima push tanpa frontend terbuka. Service worker mengirim receipt `received`, `displayed` atau `error`, lalu menampilkan `showNotification()`.
- Simulator hanya menulis DEMO. `/api/gps/ingest` selalu menulis LIVE dan memerlukan device token.
- Retensi lokasi memakai `retention_days` dan pembersihan cron. Tidak ada AI opsional yang aktif.

## 2. Dataset DEMO

### Personel dan penugasan

| ID | Personel sintetis | Jabatan | Yard | Mess |
|---|---|---|---|---|
| p01 | Aditya Pratama | Teknisi | cakung | metland |
| p02 | Bayu Saputra | Teknisi | cilincing | bizpark |
| p03 | Citra Lestari | Teknisi | marunda | metland |
| p04 | Dimas Putra | Teknisi | cakung | bizpark |
| p05 | Eka Wibowo | Teknisi | cilincing | metland |
| p06 | Fajar Nugraha | Teknisi | marunda | bizpark |
| p07 | Gita Maharani | Teknisi | cakung | metland |
| p08 | Hadi Santoso | Teknisi | cilincing | bizpark |
| p09 | Intan Permata | Koordinator | marunda | metland |

### Lokasi, koordinat dan geofence

| ID | Nama | Jenis | Latitude | Longitude | Radius |
|---|---|---|---:|---:|---:|
| cakung | Yard Cakung | yard | -6.1740 | 106.9480 | 220 m |
| cilincing | Yard Cilincing | yard | -6.1086 | 106.9330 | 240 m |
| marunda | Yard Marunda | yard | -6.1068 | 106.9620 | 240 m |
| metland | Metland Menteng | mess | -6.1872 | 106.9610 | 160 m |
| bizpark | Green Agung Sedayu Bizpark | mess | -6.1497 | 106.9465 | 180 m |
| kantor | Kantor pusat Parakan Salak | office | -6.8270 | 106.7370 | 200 m |

Tidak ada lokasi `restricted` pada seed DEMO. Koordinat adalah data fixture,
bukan perangkat LIVE.

## 3. Jam tracking, jadwal dan default

Semua sembilan schedule memiliki `days=[1,2,3,4,5,6]` (Senin–Sabtu),
`track_start=360` (06:00), `depart_by=420` (07:00), `work_start=480`
(08:00), `work_end=1020` (17:00), `tolerance=15` menit, `break_start=720`
(12:00), `break_end=780` (13:00), tanpa pengecualian dan tanpa static activity.
`trackingActive` memakai rentang `[track_start, work_end)`, hari WIB dan
`excluded_dates`.

| Parameter | Default | Satuan | Validasi/perilaku |
|---|---:|---|---|
| stale_yellow_min | 5 | menit | stale GPS > 5 menjadi kuning |
| stale_red_min | 15 | menit | stale GPS > 15 menjadi merah |
| outside_yellow_min | 5 | menit | di luar yard > 5 menjadi kuning |
| outside_red_min | 15 | menit | di luar yard > 15 menjadi merah |
| idle_radius_m | 20 | meter | radius diam |
| idle_min | 30 | menit | diam >= 30 menjadi kuning |
| wrong_yard_min | 5 | menit | yard salah > 5 menjadi kuning |
| restricted_min | 1 | menit | area terbatas >= 1 menjadi kuning |
| repeat_visits | 3 | kunjungan | tiga kunjungan yard salah menjadi kuning |
| max_accuracy_m | 75 | meter | akurasi lebih besar menjadi kuning |
| max_speed_kmh | 150 | km/jam | speed/jump tidak wajar menjadi kuning |
| eta_min_speed_kmh | 5 | km/jam | kecepatan ETA minimum |
| eta_default_speed_kmh | 24 | km/jam | fallback ETA |
| poll_seconds | 20 | detik | UI polling, konfigurasi 15–30 |
| retention_days | 30 | hari | konfigurasi 1–365 |
| reminder_minutes | 30 | menit | konfigurasi 1–1440 |
| cooldown_minutes | 2 | menit | konfigurasi 0–120, fan-out status baru tidak menunda event |

## 4. Aturan anomali, severity dan pengecualian

- `signal_loss`: tidak ada titik pada periode tracking, atau silence > 5 menit kuning dan > 15 menit merah. Jika titik terakhir tersedia, `since` adalah timestamp titik terakhir.
- `assignment`: yard atau mess pada schedule tidak ditemukan, severity kuning.
- Kualitas GPS: accuracy > 75 m atau speed > 150 km/jam atau perpindahan antartitik melebihi `max_speed_kmh` setelah koreksi akurasi, severity kuning. Satu lompatan ditolak dari rangkaian valid.
- `not_departed`: sesudah 07:00 masih di mess sebelum 08:00, kuning.
- `late_risk`: ETA sederhana melewati 08:00 sebelum jam kerja, kuning.
- `late`: belum ada bukti tiba di yard setelah 08:00, kuning sampai melewati toleransi. Setelah 08:15 menjadi merah.
- `outside`: setelah pernah tiba, posisi jelas di luar yard (`jarak > radius + accuracy`) lebih dari 5 menit kuning dan lebih dari 15 menit merah. Titik di batas ketidakpastian tidak membuktikan pelanggaran.
- `wrong_yard`: berada di yard lain lebih dari 5 menit, kuning.
- `restricted`: berada di area `restricted` minimal 1 menit, kuning. DEMO tidak memiliki area tersebut.
- `idle`: titik berada dalam radius 20 m selama minimal 30 menit di luar istirahat, kuning.
- `repeat`: tiga kunjungan ke yard lain. Satu kunjungan memerlukan dua sampel dan titik pinggir tidak memutus kunjungan.
- `exempt=true` menghentikan temuan setelah validasi sinyal/penugasan, status fase `Berizin`. `static_activity=true` mengecualikan idle. `excluded_dates` dan hari di luar schedule membuat status `inactive`.
- `permitted` adalah input simulator dan dipakai untuk simulasi izin keluar, tetapi keputusan severity tetap engine backend.

## 5. Agregasi status

Per pekerja, `evaluate()` memilih `red` jika ada finding merah, lalu `yellow`
jika ada finding, lalu `green`. Di luar tracking menjadi `inactive` tanpa finding.
Dataset memakai `aggregate()`: jika ada personel merah hasil merah, jika tidak
ada tetapi ada kuning hasil kuning, jika ada hijau hasil hijau, selain itu inactive.
Transisi status membuat `status_history` dan notification. Temuan kritis baru
dan reminder merah dapat membuat notification tambahan.

## 6. Simulator manual

Endpoint `POST /api/simulator/manual?dataset=DEMO` hanya untuk admin, memakai
JSON dan CSRF. `worker_id`, `scenario`, dan `now` wajib. `now` adalah Unix ms
hasil input datetime-local WIB. Skenario normal/recovery diterapkan ke semua
personel pada evaluasi status dataset; skenario lain menargetkan worker.

| Field | Tipe | Satuan/opsi | Default UI | Validasi server |
|---|---|---|---|---|
| worker_id | string | ID worker | worker pertama | key non-kosong, harus ada |
| scenario | enum | normal, not_departed, late_risk, late, outside, idle, wrong_yard, signal_loss, jump, recovery, custom | normal | harus ada di `scenarioIds` |
| now | number | Unix ms, ditampilkan WIB | sim.now dan jam skenario | 946684800000–4102444800000 |
| latitude | number? | derajat | sesuai skenario | -90..90 |
| longitude | number? | derajat | sesuai skenario | -180..180; latitude/longitude harus berpasangan |
| speed | number? | km/jam | sesuai skenario | 0..3000 |
| accuracy | number? | meter | sesuai skenario | 0..100000 |
| duration_minutes | number? | menit | scenario default | 0..360 |
| stationary_minutes | number? | menit | tidak ditampilkan; dipetakan ke idle_minutes | 0..360 |
| connected | boolean | koneksi GPS | true | boolean |
| permitted | boolean | izin keluar yard | false | boolean |
| yard_id | string? | ID yard | jadwal worker | key, bila dikirim harus dipakai sebagai target |

UI juga memiliki pilihan lokasi fixture dan yard tujuan, yang mengisi koordinat
atau `yard_id`. `custom` memakai `site_id` internal dari override, meski field
tersebut bukan kontrol publik utama. Semua nilai kosong berarti generator skenario.
Skenario `outside` default 10 menit, `idle` 35 menit, `wrong_yard` 10 menit,
`signal_loss` 10 menit, `recovery` 2 menit. Manual otomatis menjeda simulator
yang sedang running sebelum memproses event.

Contoh valid:

```json
{
  "worker_id":"p01",
  "scenario":"outside",
  "now":1797304800000,
  "duration_minutes":10,
  "connected":true,
  "permitted":false
}
```

## 7. Simulator otomatis

`simulation_settings` menyimpan `state` (`stopped`, `paused`, `running`),
`now`, `interval_minutes`, `probability`, `seed` dan `last_tick`. Seed awal
source adalah `42`, probability `0.15`, interval `2` menit dan jam awal
`2026-12-14 00:00:00` UTC pada migrasi pertama. UI mengizinkan interval
1/2/5/10/15 menit, probability 0–100%, seed 0–2147483647, dan jam awal hanya
diubah ketika stopped. Cron berjalan setiap menit; `scheduledTick` memajukan
simulation clock sesuai interval, menghasilkan titik deterministik per
worker/hari, memproses DEMO dan LIVE, lalu menjalankan drain push. Pause tidak
memajukan clock. Resume melanjutkan. Stop menghentikan. Reset membuat event
reset, memakai awal hari WIB plus 06:00 untuk jam simulasi dan membersihkan/
menginisialisasi histori DEMO sesuai pipeline. Detail reset aktual perlu
diverifikasi lagi bila perilaku migrasi berubah.

## 8. Push notification

Notification dibuat dalam batch D1 yang sama dengan perubahan snapshot dan
history. Trigger fan-out membuat satu `push_deliveries` per subscription yang
relevan. Status baru, critical, reminder dan test masuk segera; cooldown lama
disimpan untuk kompatibilitas, tetapi trigger terbaru tidak menunda event
status baru. Request simulator, anomaly, rules, catalog dan GPS memanggil
`ctx.waitUntil(drainPush(env))` setelah persist. Refresh snapshot juga memicu
drain. Cron adalah jalur recovery.

`drainPush` mengambil maksimal tiga delivery per batch dan kini melanjutkan
sampai tiga batch atau 15 detik. Setiap percobaan memiliki TTL sampai 15 menit,
token receipt acak, VAPID payload terenkripsi dan urgency tinggi untuk status
hijau/kuning/merah. HTTP 2xx menjadi `accepted`; 404/410 mencabut subscription;
408/429/5xx dan error request menjadi retry. Retry maksimal tiga percobaan dengan
jeda minimal 1 lalu 2 menit dan menghormati `Retry-After`; klaim sending dapat
dipulihkan setelah 2 menit. `accepted` bukan bukti HP menerima atau menampilkan.

Service worker mengirim receipt tanpa sesi halaman. Receipt server dan
`device_at` HP dipisahkan. `showNotification()` selesai sebelum receipt
`displayed`. Browser, OS, provider dan jaringan dapat menambah latency.

## 9. Skenario testing dan hasil terakhir

- `tests/engine.test.ts`: 56 tes engine dan aturan.
- `tests/api.test.ts`: auth/RBAC/CSRF, isolasi DEMO/LIVE, GPS, simulator,
  cron, reset, thresholds dan tiga siklus hijau→kuning→merah→kuning→hijau.
- `tests/push.test.ts`: 16 tes termasuk VAPID, validasi, dedup, retry, receipt,
  urgency dan batch empat subscription.
- `tests/push-ui.test.ts`: 3 tes UI. Total terakhir `npm test`: 101/101.
- Playwright terakhir: 14/14 pada satu worker, Chromium desktop/mobile.
- Typecheck dan build dry-run terakhir lulus. Deployment sebelum audit adalah
  Worker `5bc9d9b4-c616-4afb-8ea0-e2bd93055aab`; deployment audit awal adalah
  `236e24c0-3ffe-4760-9143-ac7b2f398250`, stale diagnosis
  `23e19534-2e7f-4c3e-83ad-7ba276b95845`, dan generator fix
  `9e7a135f-46e2-42bf-8252-9f64c3d2e63c`.
- Uji produksi DEMO tiga siklus (#41–52): 12/12 HTTP 201, 12/12 receipt
  received/displayed, operator melihat 12/12. Rata-rata waktu operator
  28,468 ms, maksimum 158,850 ms, 9/12 di bawah 5 detik. Dua siklus terakhir
  seluruhnya di bawah 5 detik. Status akhir DEMO hijau dan simulator paused.
- Timestamp receipt dapat mengandung perbedaan jam HP/server. Jaringan dan
  kondisi layar sepanjang rangkaian terakhir belum tercatat terpisah.

## 10. Bug, keterbatasan dan edge case

- Provider push/OS/jaringan kadang menunda receipt atau push lebih dari 100 detik,
  walaupun HTTP 201 server tercatat sekitar ratusan milidetik. Akar provider
  belum terisolasi. HTTP 201 dan receipt bukan bukti pengguna melihat.
- `device_at` bergantung jam perangkat dan tidak dikalibrasi terhadap server.
- Satu Worker restart setelah provider menerima tetapi sebelum D1 final dapat
  mengirim ulang, sesuai desain retry/idempotency praktis.
- `trackingActive` memakai hari WIB. Titik di luar shift diabaikan untuk evaluasi.
- Silence diukur dari titik terakhir dalam rentang tracking. Titik akurasi buruk
  tetap dapat menjadi latest raw dan memicu diagnosis kualitas.
- Segmen durasi anomaly terputus jika gap GPS melebihi stale threshold.
- Geofence memakai Haversine dan ketidakpastian accuracy, bukan polygon.
- Tidak ada seeded restricted DEMO. Repeat visit membutuhkan dua sampel masuk.
- Browser automation tidak mengendalikan Chrome profil pengguna dan permission
  produksi. Uji fisik Android adalah laporan operator. iPhone belum tersedia.
- Root kerja tidak memiliki metadata Git saat audit terakhir, jadi riwayat/diff
  tidak dapat diverifikasi. Ini tidak mengubah source.

## 11. API simulasi dan contoh

Endpoint admin yang relevan:

| Method/path | Fungsi |
|---|---|
| GET `/api/simulator?dataset=DEMO` | state, clock, interval, probability, seed |
| POST `/api/simulator/start` | mulai dari stopped |
| POST `/api/simulator/pause` | jeda running |
| POST `/api/simulator/resume` | lanjut paused |
| POST `/api/simulator/stop` | hentikan |
| POST `/api/simulator/reset` | reset DEMO |
| POST `/api/simulator/config` | ubah interval/probability/seed/clock |
| POST `/api/simulator/manual` | evaluasi skenario manual |
| GET `/api/workers?dataset=DEMO` | katalog worker |
| GET `/api/sites?dataset=DEMO` | katalog lokasi/geofence |
| GET `/api/schedules?dataset=DEMO` | schedule JSON |

POST memerlukan `Content-Type: application/json`, cookie session admin,
`Origin` yang sama dan `X-CSRF-Token`. Contoh konfigurasi valid:

```json
{"interval_minutes":1,"probability":0,"seed":42}
```

Contoh manual valid ada di bagian 6. Skenario GPS LIVE memakai endpoint
terpisah `POST /api/gps/ingest`, Bearer device token dan field device_id,
worker_id, latitude, longitude, timestamp, speed, accuracy, event_id. Token
dan kredensial sengaja tidak dicantumkan.

## 12. Source paths relevan

| Path | Isi |
|---|---|
| `worker/engine.ts` | waktu WIB, geofence, validasi kualitas, anomaly dan agregasi |
| `worker/scenarios.ts` | scenario IDs, expected status, frame generator, autoPoint |
| `worker/pipeline.ts` | event processing, snapshot/history/anomaly persistence |
| `worker/index.ts` | routes, auth boundary, simulator commands, cron, waitUntil |
| `worker/push.ts` | notification, fan-out/outbox, VAPID, retry, receipt, diagnostics |
| `worker/model.ts` | defaults, catalog, configuration validation |
| `web/src/simulator.tsx` | field UI, defaults, controls, payload construction |
| `web/src/model.ts` | client types, labels, scenario names, WIB helpers |
| `web/public/sw.js` | push event, receipt dan showNotification |
| `migrations/0001_core.sql` | core schema dan simulator initial row |
| `migrations/0002_push.sql` | subscriptions, notifications, outbox, retry triggers |
| `migrations/0003_demo.sql` | DEMO workers, sites, geofences, schedules |
| `migrations/0004_simulation.sql` | demo overrides |
| `migrations/0005_push_receipts.sql` | receipt fan-out/fields |
| `migrations/0006_push_latency.sql` | server/device latency fields |
| `tests/engine.test.ts` | unit engine |
| `tests/api.test.ts` | API/pipeline/simulator |
| `tests/push.test.ts` | Web Push/outbox/receipt |
| `e2e/smoke.spec.ts` | PWA/login/responsive smoke |
| `e2e/simulator.spec.ts` | simulator UI |
| `scripts/test-push-cycles.mjs` | operator-assisted production cycle timing |
| `docs/TESTING.md` | checklist and measured production history |
| `docs/PROJECT_STATUS.md` | status/deployment/known limitations |

Informasi yang ditandai sebagai belum terverifikasi adalah penyebab provider
latency, jaringan/layar pada siklus terakhir, perilaku fisik iPhone, dan detail
reset produksi setelah perubahan berikutnya.

## Audit UAT 15/12/2026 WIB

Empat FAIL UAT yang dilaporkan (TC06 outside 10 menit Aditya, TC08 idle 35
menit Bayu, TC09 wrong_yard 10 menit Citra, TC10 signal_loss 10 menit Dimas)
direproduksi melalui API dengan timestamp dan worker yang sama. Pada source
terkini keempatnya menghasilkan `expected_status=yellow` dan
`actual_status=yellow`. Setiap respons manual sekarang juga mengembalikan
`dominant_finding`, `worker_diagnostics`, dan `stale_non_target`.

Reproduksi terisolasi menghapus histori hari DEMO untuk setiap manual event,
menghasilkan titik normal segar untuk delapan worker non-target, lalu membuat
histori target sesuai generator. Keempat kasus menghasilkan 9 report, tidak ada
status merah, dan `stale_non_target=[]`. Dengan demikian engine dan generator
tidak menunjukkan akar penyebab FAIL ketika payload, tanggal, worker dan durasi
persis sama. Penyebab yang belum terverifikasi adalah kondisi sesi UAT aktual,
payload UI yang terkirim, urutan event sebelum FAIL, atau status agregat yang
terlihat tanpa rincian worker. Backend sebelumnya tidak menampilkan rincian ini.

Temuan merah valid tetap dipertahankan. `late` dapat merah setelah toleransi
15 menit, `outside` dan `signal_loss` dapat merah setelah 15 menit, kualitas
GPS buruk tetap kuning, dan agregasi dataset tetap merah bila worker mana pun
memiliki finding merah. Tidak ada hardcode warna atau penurunan severity.

### Bukti produksi setelah deployment 23e19534

Snapshot read-only menunjukkan DEMO `red`, active 2, simulator `stopped`,
simulation clock 11:00 WIB, interval 1 menit, probability 0.5, seed 42.
Worker p03 memiliki `late` merah sejak 08:00 WIB, terdeteksi pada 11:00 WIB,
dan `wrong_yard` kuning sejak 10:50 WIB. Histori p03 pada 10:50–11:00 berisi
latitude `-6.174`, longitude `106.948` (Yard Cakung), sedangkan penugasan p03
adalah Yard Marunda. Tidak ada titik p03 di Marunda, sehingga `arrived` kosong
dan rule `late` merah valid.

Pola source yang sama menjelaskan TC06. Sebelum perbaikan, override
latitude/longitude diterapkan ke seluruh frame, termasuk sampel yard awal.
Perbaikan hanya menerapkan override koordinat pada kondisi target untuk
`outside` dan `wrong_yard`; titik awal yard tetap menjadi bukti kedatangan.
