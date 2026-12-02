# Code Generation Plan — u5-portal-reporting

## Summary

- Builds: endpoint rekap `GET /api/v1/ddcls` (satu baris per keluarga versi, filter, cari, urut, paging 25) dan layar Dashboard dengan navigasi kiri
- Touches: `backend/src` (config, `reportRules.ts`, `reportRepository.ts`, `reportRoutes.ts`, `reportEventLog.ts`, `app.ts`, `roles.ts`), `backend/prisma` (dua indeks), `frontend/src` (`api.ts`, `App.tsx`, `screens/DashboardScreen.tsx`, `index.css`), `docker-compose.yml`, `.env.example`, `scripts/log-summary.sh`, `README.md`
- Tests: sekitar 85 test Vitest (backend `tests/u5`, frontend `tests/u5`, satu test beban) dengan coverage baris minimal 80% per app

Sumber: `functional-design/` (rules BR5.1–BR5.16, entities, functional-spec W1–W6), `nfr-requirements/`, `nfr-design/`, `infrastructure-design/`, `contract-summary.md` Contract 5, dan jawaban semua `*-questions.md` U5. Metodologi pengujian: test-after (tiap lapisan diimplementasikan lalu tesnya ditulis dan dijalankan sebelum lapisan berikutnya), strategi Standard, lantai coverage baris 80% (scope `mvp`).

Temuan pemeriksaan yang dibawa ke tahap ini dan dijadikan syarat langkah (bukan saran): penyuntingan query di log permintaan **dan** di penangan galat `app.ts` (Langkah 9), titik penulisan log `ddcl.list` untuk jalur berhasil dan gagal (Langkah 9), deteksi `57014` yang muncul sebagai `P2010` pada kueri mentah (Langkah 9), urutan hook sesi sebelum hook batas 2 KB (Langkah 9), pemecah seri `order` lalu `id` untuk tiga nama step (Langkah 7), cara test migrasi mencapai keadaan data U3 sebelum migrasi U5 (Langkah 4), pembersihan data test beban bersama `ddcl_test` (Langkah 13), skrip `scripts/log-summary.sh` (Langkah 13), dan catatan rollback bahwa baris migrasi tetap di `_prisma_migrations` (Langkah 13).

## Steps

### Struktur dan konfigurasi

- [x] **Step 1 — Konfigurasi laporan.** Tambah `loadReportConfig()` di `backend/src/config.ts` dan field `report: { timezone, statementTimeoutMs, txTimeoutMs }` pada `AppConfig`: `REPORT_TIMEZONE` (bawaan `Asia/Jakarta`, divalidasi sebagai zona IANA lewat `Intl.DateTimeFormat`), `REPORT_STATEMENT_TIMEOUT_MS` (bawaan 5000), `REPORT_TX_TIMEOUT_MS` (bawaan 6000, harus lebih besar dari batas pernyataan); nilai tidak sah menggagalkan start dengan pesan yang menyebut kuncinya. Teruskan ketiganya di `environment` service `backend` pada `docker-compose.yml` dengan nilai bawaan dan tulis di `.env.example`. Memenuhi NFR3.43, NFR3.42, Q1 (Infrastructure Design).
- [x] **Step 2 — Kesiapan test runner.** Runner sudah ada (Vitest di `backend` dan `frontend`). Buat `backend/tests/u5/helpers.ts` (membangun app dengan sesi dan role, seed DDCL dan keluarga versi, memakai `tests/helpers/db.ts` dan `tests/helpers/ddcl.ts` yang ada) dan `frontend/tests/u5/mock.ts` (mock `fetch` mengikuti `tests/u4/mock.ts`). Verifikasi perintah berskala Unit: `cd backend && npx vitest run tests/u5` dan `cd frontend && npx vitest run tests/u5` (dicatat di `unit-test-instructions.md`).

### Model data (indeks)

- [x] **Step 3 — Migrasi indeks.** Tambah `backend/prisma/migrations/20261202000000_u5_portal_reporting/migration.sql` dengan dua `CREATE INDEX` pada tabel `DdclDocument`: `DdclDocument_createdAt_idx` (kolom `createdAt`) dan `DdclDocument_status_idx` (kolom `status`); tambah `@@index([createdAt])` dan `@@index([status])` pada model `DdclDocument` di `schema.prisma`. Tanpa kolom, tabel, atau perubahan data (alasan: NFR4.42, keputusan NFR Requirements Q2 B; `sentAt` sengaja tidak diindeks, NFR Design Q3 A). `start-prod.sh` tidak berubah.
- [x] **Step 4 — Tes model data dan migrasi.** `backend/tests/u5/data-model.test.ts` (kedua indeks ada, `schema.prisma` sama dengan hasil migrasi tanpa drift) dan `backend/tests/u5/migration.test.ts` mengikuti pola `tests/u3/migration.test.ts`: buat database uji, terapkan migrasi sampai `20261201000000_u3_ddcl_composition` saja, isi baris DDCL, checklist, dan versi bentuk U3, jalankan migrasi U5, lalu tegaskan jumlah dan isi baris tidak berubah dan indeks terpasang. Jalankan dan lulus sebelum Step 5. (NFR4.42, NFR5.40)

### Logika bisnis

- [x] **Step 5 — Aturan kueri dan bentuk baris.** `backend/src/reportRules.ts`: parse dan validasi parameter `search`, `status`, `dateField`, `dateFrom`, `dateTo`, `sortBy`, `order`, `page` dengan satu `400 validation_error` yang mengumpulkan semua field bermasalah (BR5.3–BR5.7, BR5.15; batas `search` 200, `page` 1–100.000; tanggal sah dan `dateFrom` tidak setelah `dateTo`); `escapeLikePattern()` untuk `%`, `_`, `\`; peta kolom urut tetap dan urutan status siklus (BR5.6); batas tanggal sebagai tengah malam zona `REPORT_TIMEZONE` dengan batas atas eksklusif hari berikutnya (BR5.5, NFR4.41); tipe `DdclFamilyRow`, `VersionRef`, `DdclListPage` (entities.md). Memenuhi AC5.2.1, AC5.2.2.
- [x] **Step 6 — Tes logika.** `backend/tests/u5/reportRules.test.ts`: pencarian tepat 200 dan 201 karakter, spasi saja diabaikan, karakter khusus di-escape; status tak sah; `dateField` tak sah; `dateFrom` setelah `dateTo`; tanggal tak ada (30 Februari); `page` 0, negatif, pecahan, 100.000 dan 100.001; `sortBy` dan `order` tak sah; semua pelanggaran dikumpulkan sekaligus; nilai bawaan. Jalankan dan lulus sebelum Step 7.

### Akses data

- [x] **Step 7 — Repositori rekap.** `backend/src/reportRepository.ts` (`createReportRepository(prisma, { report })`, digabung ke `createRepository` di `repository.ts`) dengan `listDdcls(query)`: satu transaksi Prisma `isolationLevel: RepeatableRead`, `SET TRANSACTION READ ONLY`, `SET LOCAL statement_timeout` dari konfigurasi, `timeout` dan `maxWait` dari `REPORT_TX_TIMEOUT_MS`; lima pembacaan paling banyak: (1) versi terbaru per `familyId` + filter judul/status/tanggal pada versi terbaru + `total` lewat fungsi jendela + urutan dengan pemecah seri `createdAt` turun lalu `familyId` + halaman 25, (2) nama pembuat, (3) jumlah `ChecklistItem` per DDCL, (4) tiga nama pertama dari `stepSnapshot` menurut `order` lalu `id`, (5) daftar `versions` naik menurut `versionNumber`; pembacaan 2–5 dilewati bila halaman kosong; semua nilai terikat sebagai parameter, tidak ada nilai `parameterValues` yang dibaca. Pembuat kosong menjadi "Tidak diketahui" (BR5.10). Memenuhi AC5.1.1, BR5.1, BR5.8, BR5.9, NFR1.40–NFR1.42, NFR3.40, NFR3.41.
- [x] **Step 8 — Tes repositori.** `backend/tests/u5/reportRepository.test.ts` (database uji): satu dan banyak versi per keluarga, filter status terhadap versi terbaru saja (v1 Sudah Dikirim + v2 Draft), filter tanggal dibuat dan dikirim pada batas inklusif, tengah malam zona, akhir bulan, akhir tahun, tahun kabisat, `sentAt` kosong, pencarian tanpa beda huruf dan dengan `%` `_` `\`, semua kolom urut dengan pemecah seri dan `sentAt` kosong di akhir, status diurutkan menurut siklus, paging halaman pertama, terakhir, melampaui akhir (items kosong, total benar), `total` sebelum paging, jumlah dan tiga nama step dari snapshot (step sudah dihapus dari Library, baris ganda, tie `order`), pembuat kosong, versi terbaru Draft dihapus sehingga baris memakai versi sebelumnya, jumlah pembacaan database sama untuk halaman 1 dan 25 baris, tabel tidak berubah setelah daftar, pandangan konsisten saat DDCL disimpan serentak. Jalankan dan lulus sebelum Step 9.

### API

- [x] **Step 9 — Rute, pemetaan galat, dan log.**
  - `backend/src/reportRoutes.ts`: `GET /ddcls` dengan skema query (`additionalProperties` diabaikan), hook `preValidation` yang mengambil nilai pertama untuk parameter berulang, hook `onRequest` yang menolak URL mentah lebih dari 2.048 karakter dengan 400 `validation_error`, didaftarkan **setelah** hook sesi sehingga tanpa sesi tetap 401 lebih dulu; serializer respons berdaftar putih untuk field `DdclFamilyRow` (NFR2.63); header `Cache-Control: no-store` (NFR2.64). Daftarkan di `app.ts` dan tambah `'GET /ddcls': 'viewer'` di `ROUTE_ROLES` pada `roles.ts` (NFR2.60).
  - Pemetaan galat di `app.ts`: batas waktu kueri (SQLSTATE `57014`, juga bila muncul sebagai `P2010` pada kueri mentah dengan `meta.code`, dan `P2028`) dan database tak terjangkau (`P1001`, `P1002`, `P1017`) dipetakan ke 503 `service_busy` dengan `Retry-After` lewat `ServiceBusyError` penyebab `report-timeout`/`db-unreachable`; galat lain tetap 500 generik (NFR3.42, NFR2.66).
  - Penyuntingan query: `defaultLogger` mendapat serializer `req` yang membuang query string dari `url`, dan penangan galat dan `logBoundaryError` memakai path tanpa query (bukan `request.url` mentah) agar nilai `search` tidak pernah masuk log, termasuk pada jalur timeout dan galat (NFR3.45, NFR2.66).
  - `backend/src/reportEventLog.ts`: satu baris `ddcl.list` berdaftar putih (`durationMs`, `rows`, `total`, `status`, `hasSearch`, `hasStatus`, `hasDate`, `sortBy`, `page`); ditulis di penangan rute pada jalur berhasil dan oleh pembungkus `try/catch/finally` yang juga menulisnya pada jalur gagal (tingkat error dengan `errorClass`, tanpa isi kueri), warn bila `durationMs` lebih dari 2.000 (NFR3.44, NFR3.46).
  Memenuhi AC5.1.1, AC5.1.2, AC5.2.1, AC5.2.2 di lapisan API, BR5.11, BR5.15.
- [x] **Step 10 — Tes API.** `backend/tests/u5/reportApi.test.ts`: 200 bentuk respons dan kunci yang tidak diizinkan tidak ada (tidak ada email, hash, `parameterValues`, info lock), `Cache-Control: no-store`, 401 tanpa sesi (termasuk URL lebih dari 2 KB), 403 per role bila rute tidak terdaftar (viewer, editor, admin diterima), 400 mengumpulkan semua field, URL tepat 2.048 dan 2.049, parameter berulang memakai nilai pertama, parameter tak dikenal diabaikan, halaman melampaui akhir 200, 503 pada kueri lambat (batas pernyataan diperkecil) dan database mati, 500 generik pada galat tak terduga. `backend/tests/u5/logging.test.ts`: baris `ddcl.list` berisi field yang diizinkan, `hasSearch` tanpa nilai, nilai pencarian `RAHASIA123` tidak muncul di seluruh keluaran log termasuk pada 400, 503, dan 500, tingkat warn untuk durasi lebih dari 2.000, tingkat error untuk kegagalan. `backend/tests/u5/routeRoles.test.ts`: `GET /ddcls` terdaftar sebagai viewer dan tes kelengkapan role U4 tetap lulus. `backend/tests/u5/config.test.ts`: `loadReportConfig` zona sah, bawaan, tidak sah (gagal start menyebut `REPORT_TIMEZONE`), batas transaksi tidak lebih besar dari batas pernyataan. Jalankan dan lulus sebelum Step 11.

### Frontend

- [x] **Step 11 — Layar Dashboard dan navigasi kiri.**
  - `frontend/src/api.ts`: tipe `DdclFamilyRow`, `VersionRef`, `DdclListPage`, `DdclListParams` dan `listDdcls(params, signal)` (mendukung pembatalan lewat `AbortSignal`).
  - `frontend/src/screens/DashboardScreen.tsx` (+ `screens/dashboard/` bila perlu): tabel Judul (dengan pilihan versi), Pembuat, Tanggal dibuat, Tanggal dikirim ("—" bila kosong), Status (teks), Step ("N step: nama, nama, nama +M lainnya", "Belum ada step" bila 0, nama dipotong lewat CSS dengan `title`); kolom Cari (debounce 300 ms, permintaan lama dibatalkan, hanya hasil terbaru dipakai), pilihan Status, pilihan "Tanggal dibuat/Tanggal dikirim" dengan Dari/Sampai tanggal, urut lewat klik judul kolom (`aria-sort`, penunjuk teks), "Menampilkan A–B dari N", Sebelumnya/Berikutnya, Muat ulang dan waktu dimuat; keadaan memuat, gagal (Coba lagi, filter tetap), belum ada DDCL (tombol "Buat DDCL pertama" hanya editor/admin), tidak ada yang cocok ("Hapus semua filter"); halaman melampaui akhir pindah ke halaman terakhir; filter dipertahankan selama sesi dan dibuang saat logout; baris dan pilihan versi bisa dijangkau papan ketik; semua teks dirender sebagai teks (tanpa `dangerouslySetInnerHTML`); `data-testid` pada semua elemen interaktif.
  - `frontend/src/App.tsx` dan `index.css`: navigasi pindah ke panel kiri untuk semua menu (Dashboard, Library, Susun DDCL, Unduh Excel, Akun*, Audit*), Dashboard menu pertama dan halaman awal setelah login, `aria-current` dan teks aktif, panel bisa digulir sendiri, `data-testid="tab-<id>"` dipertahankan, mengklik baris atau versi menyetel `ddclId` dan pindah ke Susun DDCL, 404 saat membuka menampilkan pesan dan memuat ulang daftar.
  Memenuhi AC5.1.1, AC5.1.2, AC5.2.1, AC5.2.2, BR5.2, BR5.12, BR5.13, BR5.14, NFR1.43, NFR2.65.
- [x] **Step 12 — Tes frontend.** `frontend/tests/u5/api.test.ts` (parameter dan pembatalan), `frontend/tests/u5/dashboard.test.tsx` (tabel, status teks, step dan "+N lainnya", keadaan memuat/gagal/kosong dua jenis, tombol Buat DDCL per role, debounce dan hasil lama dibuang, filter dan urutan, paging dan teks "Menampilkan A–B dari N", halaman melampaui akhir, pilihan versi, klik baris, 404, judul berisi `<script>` tampil sebagai teks, keadaan dipertahankan lalu dibuang saat logout), `frontend/tests/u5/navigation.test.tsx` (menu per role, Dashboard pertama dan awal, `aria-current`, papan ketik). Perbarui tes U1–U4 yang mengandaikan Library sebagai tab awal (`tests/u1/app.test.tsx`, `tests/u3/*`, `tests/u4/*`) agar memilih tab secara eksplisit; tanpa melonggarkan asersi. Jalankan seluruh suite frontend dan lulus.

### Konfigurasi, dokumentasi, dan penutup

- [x] **Step 13 — Test beban, skrip log, CI, dan dokumen.** (a) `backend/tests/load/report.load.test.ts`: seed 2.000 DDCL termasuk keluarga berversi banyak, 20 pengguna serentak dengan campuran daftar, cari, filter status dan tanggal, semua urutan, dan halaman ke-2 sampai ke-60; p95 di bawah 1.000 ms (NFR1.40) dan jumlah pembacaan database sama untuk halaman 1 dan 25 baris (NFR1.42); karena `load-test.yml` berbagi database `ddcl_test` untuk semua berkas beban dan berjalan mingguan, test ini membersihkan data yang dibuatnya di `afterAll` (dan tidak menyentuh data berkas lain). (b) `scripts/log-summary.sh` (folder `scripts/` di akar dibuat; dijalankan dari akar repositori): membaca `docker compose logs --since 24h backend` dan mencetak jumlah `ddcl.list` total, lambat (warn), gagal (error), `write_busy`, `lock_conflict`, baris tingkat error, dan p95 `durationMs`; kode keluar 1 bila ada kegagalan daftar atau `write_busy` (supaya bisa dipakai skrip lain); dilint dengan `shellcheck` bila tersedia di CI dan diuji dengan keluaran log contoh di test backend. (c) `.github/workflows/ci.yml`: tidak ada tahap baru; test migrasi Step 4 berjalan dalam `test:coverage` (database `ddcl_test` dibuat oleh `tests/global-setup.ts`, test membuat database sementara sendiri untuk keadaan sebelum U5). (d) `README.md`: resep `grep` pemantauan dan skrip log, variabel `REPORT_*`, rollback (kode: `git revert`; indeks: `DROP INDEX` saja tidak cukup untuk redeploy karena baris migrasi tetap di `_prisma_migrations` — hapus barisnya juga atau tambah migrasi baru yang membuat ulang indeks; dump pra-migrasi diambil sebelum migrasi U5, bukan sesudahnya).
- [x] **Step 14 — Dokumentasi dan keterlacakan.** Perbarui `inception/contract-design/contract-summary.md` Contract 5 (query `dateField`, `sortBy`, `order`, `page`; respons `{ items, total, page, pageSize }`; galat 400/401/403/503) seperti U2 sampai U4; tulis `code-summary.md`, `source-manifest.json`, dan `traceability.json` (AC5.1.1, AC5.1.2, AC5.2.1, AC5.2.2, semua `BR5.x`, dan semua `NFRx.y` U5 dengan target berkas implementasi atau test yang ada). Jalankan seluruh suite backend dan frontend dengan coverage sebagai regresi U1–U4 dan periksa lantai 80% per app; setelah selesai dan dikonfirmasi, komit dan push ke `origin` (`project.md` ## Way of Working).

## Keterlacakan cerita ke langkah

| Cerita / kriteria | Langkah |
|---|---|
| US5.1 / AC5.1.1 (daftar judul, pembuat, tanggal dibuat, tanggal dikirim, status) | 5, 7, 8, 9, 10, 11, 12 |
| US5.1 / AC5.1.2 (kosong dengan tombol Buat DDCL pertama) | 11, 12 |
| US5.2 / AC5.2.1 (cari judul) | 5, 6, 7, 8, 9, 10, 11, 12 |
| US5.2 / AC5.2.2 (filter status) | 5, 6, 7, 8, 9, 10, 11, 12 |
| FR8.1 filter tanggal (BR5.5, Q1) | 5, 6, 7, 8, 11, 12 |
| NFR1.40–NFR1.45, NFR3.40–NFR3.47, NFR4.40–NFR4.42, NFR2.60–NFR2.66, NFR5.40 | 1, 3, 4, 7–10, 13, 14 |

## Testing Contract

```json
{
  "version": 1,
  "methodology": "test-after",
  "source": "team",
  "ordering": "implementasikan tiap lapisan yang bisa diuji (model data, endpoint API, komponen UI, fungsi generate-Excel) terlebih dahulu, lalu tulis dan jalankan test untuk lapisan tersebut sebelum lanjut ke lapisan berikutnya.",
  "scope": "mvp",
  "test_strategy": "standard",
  "project_type": "greenfield",
  "applicable_notes": [
    {
      "layer": "org",
      "text": "We treat tests as a first-class deliverable in every Bolt. The specific\nmethodology (TDD, BDD, ATDD, or classic test-after) is affirmed at\npractices-discovery and recorded in `team.md` under this heading with explicit\n`Methodology` and `Ordering` fields; Code Generation resolves those fields\nindependently from coverage, tooling, and scope notes.\n\nWhen no posture has been affirmed, our default per scope is:\n- **Methodology**: test-after\n- **Ordering**: implement each applicable testable layer, then write and run\n  that layer's tests.\n- `mvp`, `enterprise`, `feature`, `infra` add an 80% line-coverage\n  floor and CI execution before merge.\n- `bugfix`, `security-patch` add a targeted regression for the specific\n  bug/vulnerability and require the existing suite to remain green.\n- `express` uses the Minimal strategy: requirement-driven unit tests (one per\n  requirement, with a happy-path floor per component); existing tests remain\n  green.\n- `poc`, `refactor`, `workshop`, `classic` add no extra new-test floor and require the\n  existing suite to remain green.\n\nThe active `Test Strategy` still applies in every scope and determines test\nvolume/types. Scope floors are additive; they never reduce or replace the\nselected strategy.\n\nBuild and Test verifies defined coverage floors and affirmed quality targets;\nthey may not be weakened to make a step pass.\n\nAffirm a stricter posture in `team.md` if the team commits to one."
    },
    {
      "layer": "team",
      "text": "- **Methodology**: test-after\n- **Methodology evidence**: Diafirmasi manusia pada wawancara (Q3, jawaban\n  A) — test-after untuk semua bagian, bukan opsi campuran TDD. Alasan yang\n  dipertimbangkan: domain MVP ini relatif CRUD + generate-Excel tanpa logika\n  bercabang yang sangat kompleks, sehingga menulis implementasi lebih dulu\n  lalu test per lapisan dianggap cukup, termasuk untuk bagian reusable\n  step/object/rollback yang berisiko (lihat `feasibility-assessment.md` Risk\n  Analysis) — risiko itu ditangani dengan cakupan test ekstra pada lapisan\n  tersebut, bukan dengan mengubah metodologi menjadi TDD.\n- **Ordering**: implementasikan tiap lapisan yang bisa diuji (model data,\n  endpoint API, komponen UI, fungsi generate-Excel) terlebih dahulu, lalu\n  tulis dan jalankan test untuk lapisan tersebut sebelum lanjut ke lapisan\n  berikutnya.\n- Scope `mvp` menambahkan lantai coverage baris 80% dan eksekusi test di CI\n  sebelum merge.\n- Area berisiko tinggi yang perlu perhatian test ekstra: kecocokan 1:1\n  hasil ekspor Excel terhadap `DDCL BCAS PROD 202611 - TEMPLATE.xlsx` (lihat\n  `feasibility-assessment.md` Risk Analysis), dan ketepatan logika reusable\n  step/object/rollback."
    }
  ],
  "obligations": {
    "strategy": "standard",
    "strategy_volume": [
      "Five to eight tests per component.",
      "Unit tests plus integration tests for key boundaries.",
      "Add E2E, performance, or security tests when requirements demand them."
    ],
    "scope_floor": [
      "Meet an 80% line-coverage floor.",
      "Run the selected tests in CI before merge."
    ],
    "combination_rule": "Apply every selected-strategy obligation and every scope-floor obligation; neither replaces the other, and a targeted scope regression may add the narrowest necessary test type beyond the strategy default."
  },
  "plan_profile": {
    "methodology": "test-after",
    "runner_step": "Bootstrap the minimal test runner/configuration and record the exact unit-scoped command.",
    "runner_ready_before_first_test": true,
    "testable_layers": [
      "Data model / database behavior",
      "Repository / data access",
      "Business logic",
      "API / endpoint",
      "Frontend behavior"
    ],
    "steps": [
      "Project structure and production configuration skeleton.",
      "Bootstrap the minimal test runner/configuration and record the exact unit-scoped command.",
      "Data model / database behavior - implement.",
      "Data model / database behavior - write and run its tests after implementation.",
      "Repository / data access - implement.",
      "Repository / data access - write and run its tests after implementation.",
      "Business logic - implement.",
      "Business logic - write and run its tests after implementation.",
      "API / endpoint - implement.",
      "API / endpoint - write and run its tests after implementation.",
      "Frontend behavior - implement.",
      "Frontend behavior - write and run its tests after implementation.",
      "Environment/build configuration.",
      "Documentation and traceability."
    ]
  },
  "input_sha256": "sha256:6250e2e9be99892eb3fcef532875ae0eb995e2214a9a0cb8cdde83802014d4e1",
  "contract_sha256": "sha256:c8ceaaa187c7bc5187aa748299acc44c08accde3813e1f0f928ea7aa0229c3e7"
}
```
