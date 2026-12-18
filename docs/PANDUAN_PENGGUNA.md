# Panduan pengguna SENTRA

## Masuk dan memilih data

Masuk memakai akun yang dibuat administrator. Pilih dataset `DEMO` untuk data
simulasi atau `LIVE` untuk data perangkat GPS. Keduanya tidak saling bercampur.
Dashboard menyinkronkan data berkala sesuai interval yang dikonfigurasi (default
20 detik, rentang 15–30 detik). Zona waktu yang ditampilkan adalah WIB.

## Direktur

1. **Ringkasan** menampilkan status agregat, jumlah personel terpantau, anomali
   aktif, pembaruan terakhir, dan tindakan prioritas. Buka **Lihat detail** untuk
   daftar temuan, status per personel, peta, timeline dan riwayat notifikasi.
2. Pada sebuah temuan, **Konfirmasi telah membaca** hanya mencatat acknowledgement;
   kondisi tersebut tetap aktif sampai selesai secara terpisah.
3. **Riwayat status** berisi transisi status, sedangkan **Notifikasi** memuat inbox
   yang tetap tersedia meski push tidak diaktifkan.
4. Di halaman Notifikasi, status menjelaskan apakah browser mendukung push,
   izin sudah diberikan, service worker siap, dan subscription perangkat ini
   tersimpan di server. Jika browser memiliki subscription yang belum tercatat
   di server, tekan **Aktifkan notifikasi** untuk mendaftarkannya.
5. Tekan **Aktifkan notifikasi** dari browser/perangkat yang hendak menerima push
   dan izinkan permintaan browser. Admin dapat membuka **Simulator GPS** untuk
   mengantrekan uji push HIJAU, KUNING atau MERAH ke perangkat pada sesi saat ini.
   Pengulangan status tes yang sama memiliki cooldown satu menit.
6. Keluar dari aplikasi untuk mengakhiri sesi dan mencabut subscription push sesi
   itu. Mode terang/gelap tersedia dari tombol tema.

Jika izin pernah diblokir, ubah izin notifikasi untuk situs SENTRA dari pengaturan
browser, muat ulang aplikasi, lalu aktifkan kembali. Jangan mengirim kata sandi
atau private key melalui chat.

Label status menjelaskan kondisi sistem, bukan penilaian atau bukti pelanggaran
personel. Konfirmasi temuan dengan koordinator sebelum mengambil keputusan.

## Admin

Admin memiliki semua tampilan direktur serta menu **Konfigurasi**, **Simulator
GPS**, dan **Audit log**.

- **Personel**: tambah atau ubah ID, nama dan jabatan. ID yang sudah dipakai tidak
  dapat diubah.
- **Lokasi**: kelola yard, mess, kantor dan area terbatas beserta koordinat dan
  radius geofence. Latitude lokasi dibatasi server pada -89° sampai 89°.
- **Jadwal**: atur pekerja, yard/mess, jam tracking, batas berangkat, jam kerja,
  toleransi, hari kerja, waktu istirahat dan pengecualian.
- **Parameter**: ubah ambang deteksi, interval sinkronisasi, retensi lokasi,
  cooldown dan pengingat. Validasi rentang tetap dilakukan oleh server.
- **Simulator otomatis**: jalankan, jeda, lanjutkan, hentikan atau reset DEMO.
  Atur interval cron, probabilitas anomali, seed dan jam simulasi. Pekerjaan
  diproses backend melalui cron, bukan bergantung pada tab browser. Cron berjalan
  setiap menit; interval menentukan jeda minimum antar langkah dan jumlah menit
  simulasi yang dimajukan pada setiap langkah.
- **Simulator manual**: pilih skenario dan personel, tinjau input GPS di preview,
  lalu kirim ke pipeline engine yang sama dengan ingestion. Jika simulator
  otomatis sedang berjalan, backend menjedanya sebelum tes. Skenario normal
  membuat baseline seluruh personel; skenario lain menargetkan personel yang
  dipilih dan menormalkan personel lainnya. Hasil menampilkan status expected,
  actual per personel, ringkasan dataset, fase, dan alasan temuan. Jejak DEMO
  pada tanggal uji diganti; data LIVE tidak disentuh. Untuk keterlambatan,
  gunakan jam 08.10 WIB untuk 10 menit (kuning) dan 08.20 WIB untuk 20 menit
  (merah) dengan jadwal default. Sesuaikan jam terhadap jadwal yang aktif.
- **Diagnosis Web Push**: panel di halaman Simulator menyediakan tombol tes
  warna dan menampilkan delivery terbaru per perangkat tanpa endpoint atau
  kredensial subscription. `accepted` berarti provider menerima request;
  receipt `Diterima SW`/`Ditampilkan SW` berasal dari service worker dan tetap
  bukan bukti pengguna melihat notifikasi.
- **Penyelesaian anomali**: isi catatan penyelesaian. Keputusan manusia tersimpan
  terpisah dari konfirmasi membaca.
- **Audit log**: tinjau tindakan admin dan sesi yang tercatat.

Reset simulator DEMO menghapus histori dan data tracking DEMO, lalu mengatur jam
simulasi ke pukul 06.00 WIB hari ini. Data LIVE tidak terpengaruh.

## Peringatan Web Push

Inbox aplikasi adalah fallback. Status “Diterima layanan push” hanya berarti
penyedia push menerima HTTP 2xx; SENTRA tidak dapat memastikan notifikasi tampil
di layar perangkat. Service worker mencatat jika event push diterima dan jika
`showNotification()` berhasil; hasil tersebut tetap tidak memastikan pengguna
melihatnya. Push memerlukan HTTPS (loopback dapat digunakan untuk
pengembangan), VAPID, izin browser dan dukungan platform.

Judul notifikasi menampilkan status lebih dulu, misalnya `🟢 NORMAL - SENTRA
DEMO`. Simbol berwarna membedakan 🟢 Normal, 🟡 Perhatian, dan 🔴 Kritis.
Warna latar kartu notifikasi diatur oleh Android atau browser, bukan oleh SENTRA.

Pada iPhone/iPad, gunakan Safari pada iOS/iPadOS 16.4 atau lebih baru: Bagikan →
Tambahkan ke Layar Utama, buka SENTRA dari ikon tersebut, masuk, lalu aktifkan
notifikasi. Fokus dan pengaturan notifikasi sistem tetap dapat membatasi tampilan.

Jika push tidak tampil saat layar terkunci, periksa izin notifikasi browser/PWA,
pengaturan tampilan notifikasi di layar kunci, jaringan, dan mode hemat baterai.
Bandingkan juga pesan di Inbox: status diterima layanan push berarti provider
menerima permintaan, bukan bukti bahwa perangkat menampilkan notifikasi.
