# Code Summary — u5-portal-reporting

## Status build

Kode dan test dijalankan di container `ddcl-portal-backend`/`ddcl-portal-frontend` (kode dipasang lewat bind mount, `node_modules` dari image) terhadap PostgreSQL 16 Compose (`ddcl_test`).

- Backend `tests/u5`: 11 berkas (termasuk `logSummary`), semua lulus. Suite penuh backend dengan coverage: 68 berkas, 703 test lulus, 98,53% baris (lantai 80% tidak diubah).
- Frontend `tests/u5`: 3 berkas, 35 test lulus. Suite penuh frontend dengan coverage: 22 berkas, 187 test lulus, 98,92% baris.
- Test beban `report.load.test.ts` (2.000 DDCL, 1.500 keluarga, 20 pengguna serentak): p95 campuran 359 ms (batas < 1.000), p95 semua urutan x halaman 27 ms; jumlah pembacaan sama untuk halaman 1 dan 25 baris (NFR1.42). Baris seed dihapus di `afterAll` (diperiksa: 0 sisa).
- `tsc --noEmit` dan `eslint .` bersih di kedua app.

## Files created/modified

- Backend baru: `reportRules.ts`, `reportRepository.ts`, `reportRoutes.ts`, `reportEventLog.ts`, migrasi `20261202000000_u5_portal_reporting`. Diubah: `config.ts` (`loadReportConfig`), `app.ts` (serializer `req` dan path tanpa query, rute baru), `errors.ts` (dua alasan `ServiceBusyError`), `repository.ts`, `roles.ts`, `server.ts`, `schema.prisma` (dua indeks).
- Frontend baru: `screens/DashboardScreen.tsx`. Diubah: `App.tsx` (navigasi kiri, Dashboard pertama, keadaan Dashboard di shell), `api.ts` (`listDdcls`).
- Lainnya: `scripts/log-summary.sh`, `docker-compose.yml`, `.env.example`, `README.md`, Contract 5 di `contract-summary.md`.
- Test U1–U4 yang disesuaikan (bukan dilonggarkan): `frontend/tests/u1/app.test.tsx`, `u4/auth.test.tsx` (memilih tab Library secara eksplisit; setelah login kini Dashboard), `u2/mock.ts` (rute daftar bawaan), `backend/tests/u1/sanity.test.ts` (config kini memuat `report`), `backend/tests/u4/helpers.ts` (`testConfig`).

## Key decisions

- Satu pernyataan SQL (CTE `DISTINCT ON` + `LEFT JOIN LATERAL`) memberi `total` dan halaman sekaligus, juga untuk halaman melampaui akhir; lima pembacaan paling banyak dalam satu transaksi `REPEATABLE READ`, `READ ONLY`, `statement_timeout` dari konfigurasi.
- Hari filter tanggal dihitung database dari teks tanggal dan `REPORT_TIMEZONE`; kolom dibandingkan apa adanya.
- Pemetaan kegagalan (57014 juga sebagai `P2010`, `P2028`, kolam, koneksi) menjadi `ServiceBusyError` dilakukan di `reportRepository.toReportFailure`; handler `app.ts` memetakannya ke 503 dan tidak menulis `write_busy` untuk daftar (garis `ddcl.list` tingkat error sudah ada).

## Deviasi dari rencana

1. Pemetaan galat database daftar berada di `reportRepository.ts`, bukan di penangan galat `app.ts` (hasil HTTP sama; penangan `app.ts` memetakan `ServiceBusyError` baru).
2. 404 saat membuka DDCL dari Dashboard ditangani `App.tsx` dengan `getDdcl` sebelum pindah menu (satu GET tambahan), bukan dengan mengubah `DdclEditorScreen` yang tidak disebut rencana.
3. `index.css` tidak diubah: panel kiri memakai utilitas Tailwind.
4. Pencarian `ddcl.list` pada 400 dicatat tingkat info dengan `status` 400.
5. Pemeriksaan shellcheck ada di `logSummary.test.ts` (dilewati bila shellcheck tak terpasang); tidak ada tahap CI baru.

## Tests written but not executed

- `shellcheck` atas `scripts/log-summary.sh`: tidak terpasang di lingkungan ini; test melewatinya. Skrip diuji dengan log contoh lewat `sh` (dash).
- `logSummary.test.ts` dilewati bila dijalankan dari image backend saja (skrip ada di akar repo); di sini dijalankan dengan `scripts/` di-mount.

## Open issues

- Test frontend U1–U4 yang memakai timer/pengetikan (mis. `editor.test.tsx` "a 400 on the header", `lock.test.tsx`) pernah gagal sesekali ketika suite dijalankan bersamaan dengan suite backend (beban CPU); lulus saat dijalankan sendiri dan pada run bersih. Kemungkinan flaky, bukan akibat U5.
- Tanggal di tabel Dashboard ditampilkan pada zona `Asia/Jakarta` (tetap di frontend); bila `REPORT_TIMEZONE` diubah, tampilan tidak mengikuti.
- Satu edit awal ke berkas U1 dilakukan lewat Prettier yang memformat ulang berkas; dikembalikan dan `DdclEditorScreen.tsx` identik dengan HEAD.

## Tinjauan (iterasi 1: READY)

- Major diperbaiki setelah tinjauan: `backend/tests/u5/logging.test.ts` mengosongkan log sebelum assertion sehingga jalur 200/400/500 tidak terperiksa. Test kini mengumpulkan log semua jalur dan menemukan kebocoran nyata: jalur 500 mencatat `err.message` utuh (bisa memuat teks pencarian). `logBoundaryError` di `backend/src/app.ts` kini hanya mencatat kelas galat untuk `GET /api/v1/ddcls`. `tsc` bersih; `tests/u5/logging.test.ts` dan seluruh `tests/u4` lulus (22 berkas, 238 test).
- Minor tidak diperbaiki (dicatat): tidak ada baris `ddcl.list` untuk 400 karena URL > 2 KB; `sessionGate.deny()` mencatat `request.url` utuh untuk rute tak cocok tanpa sesi (mis. `/api/v1/ddcls/?search=..`); pemetaan P2028/kolam/koneksi belum punya test; tanggal tabel Dashboard tetap Asia/Jakarta; 400 pada permintaan pertama tanpa tombol hapus filter; `shellcheck` dan coverage per berkas 85% belum diukur.
