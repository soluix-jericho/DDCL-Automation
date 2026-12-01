# Infrastructure Design — u3-ddcl-composition — Questions

## Sources

- [memory] `nfr-design/logical-components.md`, `reliability-design.md`, `observability-design.md`: tidak ada layanan, port, atau container baru; yang berubah hanya konfigurasi lock (batas dan interval, divalidasi saat start), instans pembatas tulis kedua di proses backend, migrasi data U3 (BR3.18), `DdclEventLog` ke log JSON, dan test beban dengan kasus terburuk.
- [memory] U1, U2, dan U4 `infrastructure-design/`: tiga container Compose (`backend`, `frontend`, `db`), `start-prod.sh` (cadangan bersyarat bila ada migrasi tertunda pada database berisi, lalu `prisma migrate deploy`, lalu server), volume `ddcl_backups` (`BACKUP_KEEP` 10), CI GitHub Actions (`ci.yml`, `load-test.yml`), tanpa CD, rollback lewat `git revert` dan pemulihan dari dump pra-migrasi, test beban dijalankan manual di Build and Test (U4).
- [memory] `nfr-requirements/` NFR3.34 (batas lock bawaan 15 menit, interval 5 menit, interval harus kurang dari separuh batas), NFR4.31 (migrasi bertransaksi dengan prosedur cadangan U2), NFR1.30–NFR1.34 (test beban tipikal dan kasus terburuk).
- [assumption] Backend berjalan sebagai satu instance (Docker Compose lokal). Belum dikonfirmasi.

## Q1. [Arsitek/DevOps] Konfigurasi lock di Compose dan frontend

NFR3.34 mengharuskan batas lock dan interval perpanjangan dibaca dari konfigurasi dan divalidasi saat start; layar edit juga perlu tahu interval perpanjangan.

- A. **Dua variabel baru `LOCK_TTL_MINUTES` (bawaan 15) dan `LOCK_RENEW_MINUTES` (bawaan 5) diteruskan di `docker-compose.yml` dengan nilai bawaan dan ditulis di `.env.example`; backend gagal start bila tidak sah. Backend mengembalikan interval perpanjangan di info lock respons DDCL (`renewEveryMs`), sehingga frontend memakai nilai dari backend dan tidak punya variabel `VITE_*` sendiri yang bisa berbeda**
- B. Variabel backend seperti A, ditambah `VITE_LOCK_RENEW_MINUTES` di frontend (dua sumber nilai, bisa tidak sinkron)
- X. Other (please specify)

[Answer]: A

## Q2. [DevOps] Migrasi data U3 dan cadangan

Migrasi U3 mengubah `DdclDocument` yang sudah berisi data (BR3.18: kolom baru, isi baris lama, constraint unik) dan harus aman bila gagal.

- A. **`start-prod.sh` tidak berubah: cadangan bersyarat sebelum migrasi tertunda pada database berisi, lalu `prisma migrate deploy` (satu transaksi). CI mendapat satu test migrasi: database uji diisi baris `DdclDocument` bentuk lama (sebelum U3), migrasi dijalankan, lalu test menegaskan `familyId = id`, `versionNumber = 1`, tidak ada kehilangan data, constraint unik dan tanggal terpasang, dan `schema.prisma` sama dengan hasil migrasi (tanpa drift). Rollback: `git revert` dan pemulihan dari dump pra-migrasi (prosedur U2), dengan peringatan U4 tentang dump yang bisa terhapus oleh `BACKUP_KEEP`**
- B. Seperti A, ditambah uji coba migrasi pada salinan database sebelum deploy (langkah manual tambahan)
- X. Other (please specify)

[Answer]: A

## Q3. [DevOps/QA] Test beban U3

NFR1.30–NFR1.34 membutuhkan test beban tipikal dan kasus terburuk (200 + 200 baris × sekitar 50 KB), dan `tests/load` U2 sudah login lewat helper sesi sejak U4.

- A. **Skenario U3 ditambahkan ke `tests/load` dan dijalankan manual di Build and Test lewat `docker compose run --rm backend npx vitest run -c vitest.load.config.ts` (seperti U4); bukan gerbang otomatis CI dan tidak masuk `load-test.yml` terjadwal. Kasus terburuk berjalan di database uji terpisah dari data pengguna dan seed-nya dibuat oleh test itu sendiri**
- B. Skenario U3 juga ditambahkan ke `load-test.yml` terjadwal mingguan
- X. Other (please specify)

[Answer]: A

## Q4. [Ops] Pemantauan log U3

`DdclEventLog` menulis kejadian ke log JSON (`status_changed`, `version_created`, `ddcl_deleted`, `lock_acquired`, `lock_released`, `dates_changed`, `lock_conflict`, `newer_version_exists`, `readonly_write_rejected`, `write_busy`); v1 tanpa alat pemantauan.

- A. **Tanpa alat atau peringatan otomatis; README mendapat resep `grep` untuk kejadian U3 (mis. `docker compose logs backend | grep '"event":"write_busy"'`, galat server `"level":50`); metrik utama: jumlah `write_busy` (0 pada beban normal), `lock_conflict`, dan p95 `responseTime` rute U3; tidak ada dashboard**
- B. Seperti A, ditambah skrip periksa harian yang merangkum jumlah kejadian peringatan
- X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
