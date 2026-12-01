# Unit Test Instructions — u3-ddcl-composition

Metodologi: **test-after** per lapisan (Testing Contract). Strategi: Standard (5–8 test per komponen, plus test integrasi untuk batas penting). Lantai scope `mvp`: coverage baris 80% per app dan eksekusi di CI sebelum merge.

## Kerangka dan konfigurasi

- Backend dan frontend: Vitest 2.1.8 (sudah ada dari U1; tidak ada runner atau dependensi baru). Backend memakai PostgreSQL nyata (database uji `*_test`, dibuat dan dimigrasi oleh `tests/global-setup.ts`, sehingga migrasi U3 ikut diuji); frontend memakai jsdom dan Testing Library.
- Test U3 ada di `backend/tests/u3/` dan `frontend/tests/u3/`. Test beban terpisah di `backend/tests/load/ddcl.load.test.ts` (dikecualikan dari suite biasa; konfigurasi `vitest.load.config.ts`).
- Prasyarat (satu kali): `.env` berisi `TEST_DATABASE_URL` (contoh di `.env.example`) dan layanan `db` berjalan: `docker compose up -d db`.

## Perintah yang dapat dijalankan (dibatasi pada Unit ini)

Setelah kode berubah, image dibangun ulang lebih dulu karena kode disalin ke image:

```bash
docker compose build backend frontend
```

Backend, hanya test U3 (runner sudah siap sebelum test pertama):

```bash
docker compose run --rm backend npx vitest run tests/u3
```

Frontend, hanya test U3:

```bash
docker compose run --rm --no-deps frontend npx vitest run tests/u3
```

Per lapisan (dipakai selama pembangunan, tiap lapisan diuji sebelum lanjut):

```bash
docker compose run --rm backend npx vitest run tests/u3/data-model.test.ts tests/u3/migration.test.ts
docker compose run --rm backend npx vitest run tests/u3/ddclRules.test.ts tests/u3/ddclTx.test.ts tests/u3/lockService.test.ts tests/u3/ddclEventLog.test.ts tests/u3/config.test.ts
docker compose run --rm backend npx vitest run tests/u3/ddclRepository.test.ts tests/u3/checklist.test.ts tests/u3/bundle.test.ts tests/u3/status.test.ts tests/u3/versions.test.ts tests/u3/concurrency.test.ts
docker compose run --rm backend npx vitest run tests/u3/ddclApi.test.ts tests/u3/lockApi.test.ts tests/u3/statusApi.test.ts tests/u3/versionApi.test.ts tests/u3/routeRoles.test.ts tests/u3/writeLimiter.test.ts tests/u3/logging.test.ts
```

Regresi U1, U2, dan U4 yang disesuaikan (header sah, `makeDdcl`; harus tetap hijau, ini titik integrasi):

```bash
docker compose run --rm backend npx vitest run tests/u1 tests/u2 tests/u4
docker compose run --rm --no-deps frontend npx vitest run tests/u1 tests/u2 tests/u4
```

Test beban (manual, dan ikut `load-test.yml` mingguan; perintah terpisah tanpa langkah lain sesudahnya):

```bash
docker compose run --rm backend npx vitest run -c vitest.load.config.ts tests/load/ddcl.load.test.ts
```

## Target coverage

- Lantai proyek: 80% baris per app (`backend/vitest.config.ts` dan `frontend/vitest.config.ts` memuat `thresholds.lines: 80`; tidak diubah). **Lantai ini diukur Build and Test pada suite penuh** dengan `npx vitest run --coverage` per app; satu run Unit-scoped tidak menjadi hakim lantai itu, dan ambangnya tidak boleh diturunkan agar run lolos.
- Target Unit ini: semua modul baru (`ddclRules`, `ddclTx`, `lockService`, `ddclEventLog`, `ddclRepository`, `ddclRoutes`, `useDdclLock`, layar edit DDCL) mendekati 90% baris. Cabang galat (400, 403, 404, 409 per kode, 503 per sebab, deadlock diulang, lock habis di tengah simpan) wajib tersentuh.
- Target kualitas terukur dari NFR (NFR1.30–NFR1.34: p95 baca/simpan < 2 detik, versi baru dan bundle < 3 detik, tambahan lock ≤ 50 ms, kasus terburuk di bawah 10 detik) diperiksa oleh `ddcl.load.test.ts`; ambang tidak boleh dilonggarkan agar lolos.

## Mocking dan stub

- Database: **tidak di-mock**. Test repository dan API memakai PostgreSQL uji nyata, karena kunci baris (`FOR UPDATE`), `lock_timeout`, deadlock, UPDATE bersyarat, constraint, dan jam `now()` database hanya terbukti pada database sungguhan.
- Jam: kedaluwarsa lock (15 menit) diuji dengan mengubah `lockedAt` ke masa lalu lewat SQL; tidak ada penggeser jam proses di backend karena logika memakai jam database. Perpanjangan lock di frontend diuji dengan timer palsu Vitest.
- Konkurensi: beberapa permintaan dibuat dengan `Promise.all` dan gerbang `Promise` agar urutan bersilang terjadi deterministik; hasil dinilai dari keadaan akhir database (satu status, satu versi, tanpa baris setengah jalan, tanpa 500). Deadlock dan `55P03` diprovokasi dengan sesi kedua yang memegang kunci baris.
- Frontend: `fetch` di-stub dengan router `"METHOD path"` (`tests/u3/mock.ts`, pola U2 dan U4); tidak ada panggilan jaringan nyata.

## Data uji

- Setiap test backend memulai dari `truncateAll` (diperluas dengan `RollbackItem`); pengguna dibuat lewat `makeUser` (U4); step dan bundle lewat fungsi U2; DDCL lewat `makeDdcl` dengan `validHeader()`. Tidak ada data operasional atau kredensial nyata di berkas test.
- Seed 2.000 DDCL dan kasus terburuk (200 + 200 baris × ~50 KB) untuk test beban dibangkitkan lewat `INSERT ... SELECT generate_series(...)`.

## Pemeriksaan manual (tidak otomatis)

- Dengan Docker Compose utuh: dua browser (dua pengguna) membuka DDCL Draft yang sama; yang kedua melihat mode baca dengan nama pemegang lock; menutup tab pemegang lalu menunggu 15 menit melepas lock; mengubah `LOCK_TTL_MINUTES`/`LOCK_RENEW_MINUTES` ke nilai tidak sah membuat backend gagal start dengan pesan yang menyebut variabelnya.
- Migrasi pada salinan database nyata sebelum deploy bila ada DDCL berstatus Sudah Dikirim dari U1 (langkah opsional operator).
