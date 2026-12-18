# Notifikasi SENTRA

Peringatan selalu masuk ke inbox untuk dataset yang dipilih. Push membutuhkan origin HTTPS, izin pengguna, satu langganan per sesi perangkat, serta kunci VAPID yang tetap. Perangkat pengembangan dapat memakai loopback untuk pengujian lokal. Daftar penyedia yang diterima meliputi FCM untuk Chrome/Chromium, Mozilla Autopush, Apple Web Push, dan Windows Notification Service.

## Menyiapkan pengirim

1. Buat sepasang kunci dengan `node scripts/vapid.mjs --subject mailto:admin@domain-anda.id --output .dev.vars.push`. Pakai alamat yang dikelola organisasi. Script menolak menimpa file lama.
2. Untuk pengujian lokal, salin tiga entri dari file tersebut ke `.dev.vars`. Simpan cadangan terenkripsi dengan akses terbatas. File ini dikecualikan dari Git.
3. Untuk produksi, masukkan setiap nilai menggunakan `npx wrangler secret put VAPID_SUBJECT`, `npx wrangler secret put VAPID_PUBLIC_KEY`, dan `npx wrangler secret put VAPID_PRIVATE_KEY`. Jalankan migrasi dan deploy Worker. Simpan key privat hanya di server. Perubahan kunci memerlukan pendaftaran ulang langganan di perangkat.
4. Masuk ke aplikasi, aktifkan notifikasi, izinkan permintaan browser dan kirim uji. Uji hanya menargetkan perangkat pada sesi saat ini. Admin dapat menguji HIJAU/KUNING/MERAH dari menu Simulator; pengulangan warna yang sama dibatasi satu menit. Lakukan logout dari aplikasi untuk mencabut langganan sesi tersebut.

Pada Windows, batasi akses file kunci melalui izin folder akun. Pada mesin bersama gunakan penyimpanan rahasia organisasi.

## Perangkat

- **Android**. Buka aplikasi melalui HTTPS di Chrome yang mendukung Push API. Izinkan notifikasi aplikasi dan periksa izin Chrome pada pengaturan sistem.
- **iPhone/iPad**. Minimal iOS/iPadOS 16.4. Di Safari gunakan Bagikan → Tambahkan ke Layar Utama. Buka SENTRA dari ikon tersebut, masuk, lalu tekan tombol aktivasi. Izin diminta lewat interaksi pengguna. Mode Fokus dan pengaturan notifikasi sistem dapat memengaruhi tampilan. [Panduan WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- **Laptop**. Gunakan browser dengan Service Worker, Push API, dan izin notifikasi sistem. Setiap profil browser memiliki langganan sendiri.

## Arti status pengiriman

Inbox menampilkan peristiwa walaupun push belum diaktifkan. Status **Dalam antrean pengiriman** mencakup pekerjaan baru, sedang dikirim, atau menunggu percobaan ulang. HTTP 2xx/`accepted` berarti penyedia menerima permintaan, bukan bukti notifikasi tampil. Diagnosis admin membedakan antrean, accepted/failed/retry dan receipt **Diterima SW** atau **Ditampilkan SW**. Receipt `displayed` membuktikan Promise `showNotification()` berhasil, tetapi tidak membuktikan pengguna melihatnya. Verifikasi layar perangkat tetap memerlukan pengujian fisik. Konfirmasi peringatan dilakukan secara terpisah saat pengguna masuk ke aplikasi.

Worker menandatangani VAPID dengan ES256 dan mengenkripsi payload menggunakan aes128gcm. Layar kunci hanya memuat status umum. Tautan membuka detail setelah pemeriksaan sesi. [Pustaka Web Crypto yang digunakan](https://github.com/block65/webcrypto-web-push/tree/master/packages/web-push)

Worker memakai compatibility flag `fetch_redirect_error` karena pengirim
menolak redirect provider secara sengaja. Error jaringan dicatat dengan
tahap, kelas, dan pesan yang sudah disanitasi; endpoint serta token tidak
disimpan.

Judul push menempatkan status sebelum nama aplikasi dan dataset, misalnya
`🟢 NORMAL - SENTRA DEMO`. Simbol statusnya 🟢 normal, 🟡 perhatian,
🔴 kritis, dan ⚪ monitoring tidak aktif. Warna ini berada pada ikon judul;
tampilan latar notifikasi tetap mengikuti browser dan sistem operasi.

## Operasional

Tabel `notifications` menyimpan event dengan idempotency key per dataset/event. Trigger D1 menyalin event ke `push_deliveries` untuk setiap perangkat terdaftar; constraint mencegah duplikasi per event/perangkat. Tabel outbox bertahan lintas request, dan cron setiap menit mengklaim pengiriman, retry, serta pekerjaan yang worker sebelumnya tinggalkan. Setiap upaya mengisi `push_attempts` dengan waktu, status, kode HTTP, dan hash token receipt. Token mentah hanya dikirim dalam payload Web Push terenkripsi, tidak disimpan di D1. Respons 404/410 mencabut langganan. Logout atau perpindahan akun pada endpoint yang sama membatalkan antrean lama.

Event status, temuan kritis, reminder, dan tes baru tidak ditunda atau digugurkan oleh cooldown. Nilai `cooldown_minutes` lama dipertahankan untuk kompatibilitas konfigurasi, tetapi tidak lagi menunda fan-out push. Pekerjaan kedaluwarsa 15 menit setelah dibuat; kegagalan koneksi, 408, 429, dan 5xx mendapat maksimal tiga percobaan dengan jeda 1 lalu 2 menit dan menghormati `Retry-After`. Worker yang terputus dapat melanjutkan pekerjaan setelah masa klaim dua menit. Jika Worker terputus setelah penyedia menerima pesan tetapi sebelum status tersimpan, pesan bisa terkirim ulang. Tag unik per notifikasi menjaga transisi warna berbeda tidak saling menggantikan. Periksa antrean dengan `SELECT state, count(*) FROM push_deliveries GROUP BY state;`.

Service worker memanggil `/api/push/receipt` dari event `push` melalui `event.waitUntil()`. Ia melaporkan fase `received`, lalu `displayed` setelah `showNotification()` berhasil, atau nama error bila gagal. Endpoint memakai token acak sekali-per-percobaan, memverifikasi hash dan kedaluwarsa, tidak membutuhkan sesi halaman aktif, serta menerapkan rate limit. Receipt adalah diagnosis teknis dan bukan konfirmasi pengguna.

### Jika pendaftaran browser gagal

Jika izin notifikasi sudah diberikan tetapi aktivasi menampilkan
`Registration failed - push service error`, browser gagal membuat subscription
melalui `PushManager.subscribe`. Dalam alur ini, endpoint Worker belum menerima
subscription. Periksa dukungan dan konektivitas layanan push browser, service
worker HTTPS, serta konfigurasi pasangan VAPID sebelum mengulang. Pastikan
subscription tercatat sebelum mengirim uji; izin browser saja bukan bukti
subscription atau delivery berhasil.

