# Integrasi GPS LIVE

## Endpoint

`POST https://<worker-url>/api/gps/ingest`

Endpoint menerima integrasi perangkat/vendornya sendiri melalui HTTPS dan
memasukkan data ke pipeline backend. Saat ini vendor GPS spesifik belum
diintegrasikan; sistem vendor harus mengirim payload ke kontrak ini.

### Header

```http
Content-Type: application/json
Authorization: Bearer <device-token>
```

Autentikasi Bearer hanya mengidentifikasi perangkat yang sudah diprovision dan
worker yang terikat padanya. Endpoint ini selalu memproses dataset `LIVE`;
client tidak dapat memilih dataset, role, severity atau status anomali.

### Payload

```json
{
  "device_id": "gps-001",
  "worker_id": "p01",
  "latitude": -6.174,
  "longitude": 106.948,
  "timestamp": "2026-12-14T08:30:00+07:00",
  "speed": 12.5,
  "accuracy": 8,
  "event_id": "gps-001-000042"
}
```

Semua field wajib. Latitude/longitude adalah derajat desimal; speed km/jam;
accuracy meter. `timestamp` dapat berupa Unix milliseconds atau string ISO-8601
dengan `Z`/offset timezone. Gunakan waktu pengukuran, bukan waktu upload.
`event_id` harus unik untuk setiap event pada satu perangkat agar retry aman.

### Hasil dan kesalahan

- HTTP 200: event diterima pipeline; body menyertakan summary dan hasil
  pemrosesan, atau penanda `duplicate`/`ignored` bila sesuai.
- 400: JSON, format ID atau nilai payload tidak valid.
- 401: Bearer tidak cocok dengan perangkat/worker yang didaftarkan.
- 413: body melebihi batas 16 KiB.
- 422: timestamp valid secara format tetapi di luar rentang penerimaan.
- 429: batas laju permintaan terlampaui.
- 500: kegagalan server yang tidak terduga; retry dengan backoff dan event ID
  yang sama.

Permintaan dibatasi per IP dan per device. Perangkat hanya diterima saat jadwal
tracking worker aktif; data yang di luar shift diabaikan. Timestamp masa depan
ditolak. Event duplikat tidak diproses dua kali. Titik lama dalam batas retensi
tetap tunduk pada aturan urutan pipeline dan hari WIB.

## Provisioning token

1. Buat token acak kuat minimal 32 karakter menggunakan secret manager.
2. Set `SENTRA_DEVICE_TOKEN`, `SENTRA_WORKER_ID` dan `SENTRA_DEVICE_ID` pada
   environment proses yang aman.
3. Jalankan `npm run device -- --remote` setelah worker ada dan migrasi selesai.
   Script hanya menyimpan hash token.
4. Simpan token plaintext hanya pada secret store perangkat/gateway. Rotasi
   dengan mengganti record perangkat dan token; jangan mengirim token ke log.

Gunakan `npm run device` tanpa `--remote` untuk D1 lokal. ID personel harus
terlebih dahulu tersedia di dataset LIVE. Data DEMO tidak dapat dikirim melalui
endpoint ini.

## Integrasi vendor

Jika vendor tidak dapat mengirim format di atas, buat adapter/gateway yang
memetakan identitas perangkat, timestamp, koordinat, speed, accuracy dan event
unik ke kontrak SENTRA. Adapter wajib memvalidasi identitas sumber dan tidak
boleh mengirim severity atau keputusan anomali. Gunakan TLS, retry terbatas,
event ID stabil dan pantau respons HTTP. Jangan mengirim data lokasi di luar
periode tracking yang disetujui.
