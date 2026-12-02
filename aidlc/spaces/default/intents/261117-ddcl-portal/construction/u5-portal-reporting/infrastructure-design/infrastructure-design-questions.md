# Infrastructure Design — u5-portal-reporting — Questions

## Sources

- [memory] U5 `nfr-design/logical-components.md`, `reliability-design.md`, `performance-design.md`, `observability-design.md`: tidak ada layanan, port, atau container baru; yang berubah hanya konfigurasi `REPORT_TIMEZONE` (divalidasi saat start), batas waktu pernyataan 5 detik dan transaksi 6 detik yang dapat dikonfigurasi, migrasi dua indeks (`createdAt`, `status`), log `ddcl.list`, dan test beban daftar.
- [memory] U1 sampai U4 `infrastructure-design/`: tiga container Compose (`backend`, `frontend`, `db`), `start-prod.sh` (cadangan bersyarat sebelum migrasi tertunda, lalu `prisma migrate deploy`, lalu server), volume `ddcl_backups` (`BACKUP_KEEP` 10), GitHub Actions (`ci.yml`, `load-test.yml` mingguan menjalankan `npm run test:load` yang memuat semua berkas di `backend/tests/load`), tanpa CD, rollback lewat `git revert` dan pemulihan dari dump pra-migrasi, `docker-compose.yml` sudah meneruskan `LOCK_TTL_MINUTES` dan `LOCK_RENEW_MINUTES` dengan nilai bawaan.
- [memory] `nfr-requirements/` NFR3.43 (`REPORT_TIMEZONE`), NFR4.42 (migrasi hanya indeks, dapat dibatalkan), NFR1.40 (test beban).
- [assumption] Backend berjalan sebagai satu instance (Docker Compose lokal); gambar PostgreSQL resmi sudah memuat basis data zona waktu IANA untuk `AT TIME ZONE`. Belum dikonfirmasi.

## Q1. [Arsitek/DevOps] Konfigurasi laporan di Compose

NFR3.43 mengharuskan `REPORT_TIMEZONE` divalidasi saat start; Anda sudah mengonfirmasi batas 5 detik dan 6 detik yang dapat dikonfigurasi (NFR Design Q2).

- A. **Tiga variabel baru: `REPORT_TIMEZONE` (bawaan `Asia/Jakarta`), `REPORT_STATEMENT_TIMEOUT_MS` (bawaan 5000), `REPORT_TX_TIMEOUT_MS` (bawaan 6000), diteruskan di `environment` service `backend` pada `docker-compose.yml` dengan nilai bawaan dan ditulis di `.env.example`; `loadReportConfig()` memvalidasi saat start (zona IANA sah, dua batas waktu bilangan bulat positif dengan batas transaksi lebih besar dari batas pernyataan) dan gagal start dengan pesan yang menyebut kuncinya; frontend tidak punya variabel baru**
- B. Hanya `REPORT_TIMEZONE` yang dapat dikonfigurasi; batas waktu tetap di kode
- X. Other (please specify)

[Answer]: A

## Q2. [DevOps] Migrasi indeks dan cadangan

Migrasi U5 hanya menambah dua indeks, tidak mengubah data.

- A. **`start-prod.sh` tidak berubah (cadangan bersyarat, lalu `prisma migrate deploy`). CI mendapat satu test migrasi: database uji berisi data U3 dan U4, migrasi U5 dijalankan, lalu test menegaskan kedua indeks ada, jumlah dan isi baris DDCL tidak berubah, dan `schema.prisma` sama dengan hasil migrasi (tanpa drift). Rollback: `git revert` dan `DROP INDEX` bila perlu, atau pemulihan dari dump pra-migrasi (prosedur U2)**
- B. Seperti A, tanpa test migrasi khusus (cukup test migrasi U3 yang sudah ada)
- X. Other (please specify)

[Answer]: A

## Q3. [DevOps/QA] Test beban daftar

NFR1.40 butuh test beban 2.000 DDCL dan 20 pengguna serentak. Di U3 skenario beban yang ditaruh di `backend/tests/load` ternyata ikut run mingguan `load-test.yml` karena konfigurasi memuat semua berkas di folder itu.

- A. **Skenario daftar ditambahkan sebagai `backend/tests/load/report.load.test.ts`, memakai seed 2.000 DDCL yang dibuat test sendiri di database uji terpisah; dijalankan manual di Build and Test (`docker compose run --rm backend npx vitest run -c vitest.load.config.ts tests/load/report.load.test.ts`) dan ikut run mingguan otomatis tanpa perubahan workflow; bukan gerbang `ci.yml`**
- B. Sama seperti A, tetapi dikecualikan dari run mingguan (perlu mengubah konfigurasi beban)
- X. Other (please specify)

[Answer]: A

## Q4. [Ops] Pemantauan log daftar

NFR3.44 sampai NFR3.47: satu baris log `ddcl.list` per permintaan; tanpa metrik atau peringatan baru.

- A. **Tanpa alat atau peringatan otomatis; README mendapat resep `grep` (mis. `docker compose logs backend | grep '"event":"ddcl.list"'`, yang lambat di tingkat warn, dan galat server `"level":50`); metrik utama: p95 `durationMs` `ddcl.list` (target < 1.000 ms) dan jumlah `status` ≥ 500 (0 pada beban normal); tidak ada dashboard**
- B. Seperti A, ditambah skrip periksa harian
- X. Other (please specify)

[Answer]: B

## Assumptions & Open Questions

- [assumption] Lihat Sources: satu instance backend dan basis data zona waktu IANA tersedia di gambar PostgreSQL yang dipakai Compose. Bila ada yang keliru, sebutkan di jawaban.

## Consolidated Summary Confirmation

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
