# Konteks pengembangan SENTRA

## Tujuan

SENTRA adalah MVP monitoring operasional berbahasa Indonesia untuk 9 personel
DEMO dan integrasi GPS LIVE. Backend adalah sumber kebenaran. Temuan GPS adalah
indikasi untuk ditinjau manusia, bukan bukti pelanggaran.

## Arsitektur

- `web/`: React, Vite, TypeScript, Tailwind CSS, Leaflet dan PWA.
- `worker/`: REST API Cloudflare Worker, autentikasi, rule engine, pipeline,
  simulator dan pengiriman Web Push.
- `migrations/`: skema D1, tabel push, data DEMO dan state simulator.
- `scripts/`: bootstrap akun, registrasi perangkat LIVE dan pembuatan VAPID.
- `tests/`: tes Vitest untuk engine, API dan Web Push; `e2e/` berisi smoke test
  Playwright.
- Dataset `DEMO` dan `LIVE` harus tetap terisolasi. Simulator hanya menulis ke
  DEMO; ingestion perangkat hanya menulis ke LIVE.
- `worker/pipeline.ts` adalah pipeline bersama untuk data simulator dan GPS.

## Aturan perubahan

- Pertahankan TypeScript ketat, validasi input di server dan pesan kesalahan
  eksplisit. Jangan memindahkan penentuan severity ke frontend.
- Gunakan UTC Unix milliseconds untuk waktu absolut dan WIB untuk jadwal/tampilan.
- Jangan menyimpan lokasi aktual di luar periode tracking; pertahankan retensi
  yang dapat dikonfigurasi.
- Setiap perubahan yang memengaruhi aturan, endpoint, migrasi atau setup harus
  disertai pembaruan tes/dokumentasi terkait.
- Jangan menambahkan kredensial, token GPS, atau private VAPID key ke repository.
  Akun dibuat melalui `scripts/bootstrap.mjs`; perangkat melalui
  `scripts/device.mjs`.
- Perubahan skema baru harus berupa migrasi berikutnya; jangan mengedit migrasi
  yang sudah diterapkan ke lingkungan bersama.
- Jangan menyatakan build, tes, deployment, push, atau uji perangkat berhasil
  tanpa menjalankannya dan mencatat hasil sebenarnya.

## Perintah

- Untuk audit push, gunakan jam nyata. Waktu skenario DEMO adalah jam sintetis.
  Cocokkan ID notifikasi, subscription direktur, dan nomor percobaan di D1.
  Bedakan timestamp server, timestamp HP, dan waktu tampilan yang dicatat operator.
- Mulai uji terawasi dengan `node scripts/test-push-cycles.mjs` setelah baseline
  DEMO HIJAU dan simulator dijeda. Login admin melalui jendela Chromium, lalu
  operator mencatat setiap tampilan pada HP terkunci lewat tombol di laptop.

Node.js minimal 22.13.0 diperlukan.

- `npm run setup`: migrasi D1 lokal.
- `npm run dev`: build web lalu jalankan Worker lokal di port 8787.
- `npm test`: seluruh tes Vitest.
- `npm run typecheck`: typecheck Worker dan web.
- `npm run build`: typecheck, build web dan dry-run deploy.
- `npm run e2e`: tes browser Playwright; perlu migrasi lokal dan browser Chromium.
- `npm run deploy`: build dan deploy Cloudflare Worker.

Lihat `README.md` dan `docs/` untuk setup lokal, deploy dan integrasi GPS.
