# Code Generation Plan — u3-ddcl-composition

## Summary

- Builds: Penyusunan DDCL yang sebenarnya: header wajib dengan batas ukuran, checklist dan rollback dengan snapshot step, pasang bundle, tanggal dan status searah (Draft → Sudah Dikirim → Tereksekusi → Di-rollback), lock edit 15 menit, versi baru dari DDCL yang sudah dikirim, hapus Draft oleh admin, tabel Capture kosong, dan layar edit DDCL di frontend.
- Touches: `backend/prisma/` (skema + satu migrasi), `backend/src/` (aturan, transaksi, repositori, rute U3, peta role, error handler), `backend/tests/` (suite baru U3; suite U1 dan U2 disesuaikan, bukan dilonggarkan), `frontend/src/` (klien API, layar edit DDCL dengan lock), `docker-compose.yml`, `.env.example`, `README.md`, `contract-summary.md`.
- Tests: sekitar 110 test (unit, integrasi PostgreSQL nyata, API lewat `app.inject`, konkurensi, komponen React) ditambah 1 suite beban (tipikal dan kasus terburuk); seluruh suite U1–U4 dijalankan ulang sebagai regresi.
- Adds: 3 elemen data-model yang tidak diminta langsung oleh artefak hulu (indeks `ChecklistItem.ddclId`, `RollbackItem.ddclId`, `RollbackItem.checklistItemId`); see Assumptions

## Sumber dan keputusan yang dipakai

Semua dari artefak Unit ini: `functional-design/{functional-spec,rules,entities}.md` (BR3.1–BR3.18, Alur 1–9), `nfr-requirements/*` (NFR1.30–NFR1.35, NFR2.40–NFR2.51, NFR3.30–NFR3.42, NFR4.30–NFR4.32, NFR5.30), `nfr-design/*` (`ddclTx`, pembatas tulis U3, `DdclEventLog`, perilaku layar saat lock hilang), `infrastructure-design/*` (variabel lock, migrasi lewat `start-prod.sh`, test beban), `contract-design/contract-summary.md` (Contract 3), dan story AC2.1.1–AC2.4.1, AC3.1.1–AC3.2.2, AC6.1.1–AC6.1.2.

Urutan mengikuti Testing Contract: **test-after, per lapisan** (implementasikan lapisan, lalu tulis dan jalankan test lapisan itu sebelum lanjut). Tanpa dependensi baru di backend maupun frontend.

## Deviasi dari desain yang sudah direview (perlu persetujuan Anda)

Review tahap sebelumnya meninggalkan catatan yang artefaknya sudah beku. Rencana ini menanganinya di kode, bukan dengan mengedit artefak itu:

1. **Rantai pemeriksaan per rute menggantikan langkah 5 di `security-design.md`.** Desain itu menulis "Draft dan lock aktif" untuk semua rute tulis, padahal BR3.7, BR3.8, BR3.11, dan BR3.14 mengizinkan beberapa rute pada DDCL non-Draft atau tanpa lock. Yang dibangun mengikuti `rules.md` (sumber kebenaran), per rute:

   | Rute | Role minimal | Status yang diizinkan | Lock |
   |---|---|---|---|
   | `GET /ddcls/{id}` | viewer | semua | tidak |
   | `POST /ddcls` | editor | (membuat Draft) | dipegang pembuat |
   | `PATCH /ddcls/{id}` (header), baris checklist (tambah, ubah, hapus, duplikasi), `bundle-items`, baris rollback (ubah, hapus) | editor | Draft (403 selain itu) | wajib milik pemanggil |
   | `POST /ddcls/{id}/lock` | editor | Draft (403 selain itu) | mengambil atau memperpanjang |
   | `DELETE /ddcls/{id}/lock` | editor | semua (idempoten) | melepas |
   | `POST /ddcls/{id}/submit` | editor | Draft | wajib milik pemanggil, header lengkap |
   | `POST /ddcls/{id}/execute` | editor | Sudah Dikirim | tidak |
   | `POST /ddcls/{id}/rollback` | editor | Tereksekusi | tidak |
   | `PATCH /ddcls/{id}/dates` | editor | selain Draft (403 di Draft) | tidak (baris header dikunci `FOR UPDATE`) |
   | `POST /ddcls/{id}/versions` | editor | Sudah Dikirim, Tereksekusi, Di-rollback | tidak |
   | `DELETE /ddcls/{id}` | admin | Draft | tidak boleh dipegang orang lain |

2. **Pemetaan galat `ddclTx` dilengkapi** (catatan review NFR Design): `lock_timeout` 3 detik (SQLSTATE `55P03`, dikenali dari `P2010` `meta.code` atau pesan `lock timeout`) menjadi `ServiceBusyError` (503, `Retry-After`); deadlock `40P01` atau `P2034` mengulang **seluruh transaksi satu kali** (tidak ada yang tersimpan, jadi aman; ini bukan retry HTTP) lalu `RetryExhausted` (409) seperti Library; transaksi yang melewati `timeout` 10 detik (`P2028`) menjadi 503 generik; kolam habis (`P2024`) sudah dipetakan 503 oleh error handler yang ada. Potensi deadlock lintas Unit (kunci kunci-bersama pada `Step` oleh `ChecklistItem.stepId` versus `FOR UPDATE` Library) ditangani oleh ulang satu kali itu dan diuji.
3. **Test beban U3 berada di `backend/tests/load/ddcl.load.test.ts`** (bukan `tests/load` di akar), sehingga ikut dijalankan `load-test.yml` mingguan lewat `npm run test:load`; `infrastructure-design/cicd-pipeline.md` menulis sebaliknya. Yang dibangun: skenario beban U3 **ikut run mingguan** dan juga bisa dijalankan manual; kasus terburuk membuat seed sendiri di database uji.
4. **Kolam koneksi**: dua pembatas tulis (Library 4 + DDCL 4) di atas `connection_limit=10` menyisakan sedikit koneksi untuk baca dan sesi. Rencana ini memeriksa nilai saat ini di `docker-compose.yml` dan `.env.example` dan, bila 10, menaikkannya ke 14 (perubahan konfigurasi yang dicatat di README dan `code-summary.md`).
5. **`GET /ddcls` (daftar keluarga versi, BR3.15) tidak dibangun di Unit ini**: Contract 5 milik U5. U3 membangun `GET /ddcls/{id}` yang memuat `versions` untuk keluarganya. Frontend U3 membuka DDCL yang baru dibuat atau baru direvisi dan membuka versi lain dari dropdown `versions`; layar daftar adalah U5.

## Steps

### Fase A — Kerangka dan konfigurasi

- [x] **Step 1 — Konfigurasi lock.** `backend/src/config.ts`: `AppConfig` mendapat `lock: { ttlMinutes, renewMinutes }` dari `LOCK_TTL_MINUTES` (bawaan 15) dan `LOCK_RENEW_MINUTES` (bawaan 5); `loadConfig` melempar galat yang menyebut nama variabelnya bila bukan bilangan bulat positif atau bila `renewMinutes * 2 >= ttlMinutes` (NFR3.34, BR3.9). Tidak ada dependensi baru. Memenuhi: NFR3.34, infrastructure-specification (Konfigurasi lock).
- [x] **Step 2 — Runner test dan helper.** Runner Vitest U1 dipakai ulang (tanpa runner baru; ambang coverage 80% tidak diubah). Folder baru `backend/tests/u3/` dan `frontend/tests/u3/`. `backend/tests/helpers/db.ts`: `truncateAll` diperluas dengan `"RollbackItem"` (sebelum `ChecklistItem`). `backend/tests/u3/helpers.ts` baru: `validHeader()` (tujuh field sah), `makeDdclViaApi(app, as)`, `makeStep(prisma, {...})` dan `makeBundle(...)` (memakai fungsi U2), `setLockedAt(prisma, id, minutesAgo)`. Perintah unit-scoped dicatat di `unit-test-instructions.md`.

### Fase B — Model data / database (BR3.8, BR3.9, BR3.12, BR3.14, BR3.18; NFR4.30–NFR4.32, NFR1.35)

- [x] **Step 3 — Skema Prisma.** `backend/prisma/schema.prisma`:
  - `enum DdclStatus`: tambah `Tereksekusi` dan `DiRollback @map("Di-rollback")` di samping `Draft` dan `SudahDikirim` (BR3.8, entities.md DdclDocument.status).
  - `enum ItemSource` baru (`step`, `bundle`; entities.md ChecklistItem.source dan RollbackItem.source; BR3.6).
  - `DdclDocument`: tambah `familyId String` (entities.md; BR3.14), `versionNumber Int @default(1)` (BR3.14), `parentDdclId String?` (FK ke `DdclDocument`, `onDelete: Restrict`; BR3.14, BR3.16), `sentAt`, `executedAt`, `rolledBackAt DateTime?` (BR3.7), `rollbackNote String? @db.VarChar(500)` (BR3.8), `lockedByUserId String?` (FK ke `User`, `onDelete: Restrict`; BR3.9) dan `lockedAt DateTime?` (BR3.9); relasi `rollbackItems`, `family`/`parent` dan `User.lockedDdcls`; `@@unique([familyId, versionNumber])` (BR3.14, BR3.18) dan `@@index([parentDdclId])` (NFR1.35).
  - `ChecklistItem`: tambah `source ItemSource @default(step)` (BR3.6); relasi `rollbackItem RollbackItem?`.
  - `RollbackItem` baru: `id`, `ddclId` (FK `DdclDocument`), `checklistItemId String?` (FK `ChecklistItem`, `onDelete: Cascade`; BR3.12), `order Int`, `source ItemSource`, `parameterValues Json?`, `stepSnapshot Json` (entities.md RollbackItem; BR3.2, BR3.4, BR3.6, BR3.12).
  - Tiga indeks teknis: lihat Assumptions.
- [x] **Step 4 — Migrasi SQL `20261201000000_u3_ddcl_composition`** (ditulis tangan setara `--create-only`, ditinjau manual), satu transaksi: `ALTER TYPE ... ADD VALUE` untuk dua status baru (nilai baru **tidak dipakai** di migrasi yang sama, jadi constraint di bawah membandingkan `status::text` agar tidak memicu "unsafe use of new value"); enum `ItemSource`; kolom baru nullable lebih dulu; isi baris lama: `familyId = id`, `versionNumber = 1`, `parentDdclId` kosong, lock kosong, dan `sentAt = createdAt` bagi baris `Sudah Dikirim` (BR3.18); lalu `SET NOT NULL` pada `familyId` dan `versionNumber`; constraint unik `(familyId, versionNumber)`, FK `familyId` dan `parentDdclId`, `CHECK (parentDdclId <> id)`, `CHECK` urutan tanggal `sentAt <= executedAt <= rolledBackAt` bila terisi, `CHECK` lock `(lockedByUserId IS NULL) = (lockedAt IS NULL)`, `CHECK` status-tanggal (Draft tanpa tanggal status; status lanjutan mewajibkan tanggalnya) dengan `status::text`; tabel `RollbackItem` dengan FK dan indeks; kolom `ChecklistItem.source`. Aman di atas data lama (hanya Draft dari U1 dan U4). Cadangan pra-migrasi U2 di `start-prod.sh` tetap berlaku dan tidak diubah.
- [x] **Step 5 — Test model data dan migrasi** (`tests/u3/data-model.test.ts`, `tests/u3/migration.test.ts`): default `status`, `versionNumber`, `source`; unik `(familyId, versionNumber)` menolak duplikat; `parentDdclId` tidak boleh dirinya sendiri; FK menolak DDCL induk dihapus selama ada anak (Restrict); `CHECK` tanggal, lock, dan status-tanggal menolak keadaan tidak sah; `RollbackItem` ikut terhapus saat `ChecklistItem` pasangannya dihapus (Cascade) dan tidak terhapus saat step Library dihapus; indeks dan constraint ada di `pg_indexes` dan `pg_constraint`; migrasi pada tabel `DdclDocument` berisi baris bentuk lama (sebelum U3, termasuk satu baris `Sudah Dikirim`) mengisi `familyId = id`, `versionNumber = 1`, `sentAt`, tanpa kehilangan data, dan migrasi yang gagal di tengah tidak meninggalkan perubahan (transaksi). Sesuaikan `tests/u1/data-model.test.ts`, `tests/u2/data-model.test.ts`, dan `tests/u2/migration.test.ts` bila membuat `DdclDocument` langsung (kolom `familyId` wajib: pakai helper). Jalankan.

### Fase C — Logika bisnis (BR3.1, BR3.3, BR3.4, BR3.7, BR3.8; NFR2.40–NFR2.43, NFR3.30–NFR3.33, NFR3.40)

- [x] **Step 6 — Aturan input.** `backend/src/ddclRules.ts` baru (gaya U2: fungsi validasi domain, bukan koersi): `validateCreateDdcl` dan `validateHeaderPatch` (BR3.1: judul dan enam field wajib setelah spasi ujung dibuang, `technicalChange` opsional; judul, Impacted System, Environment, Phase/Release # ≤ 200 karakter; Release Objective dan Technical Change ≤ 5.000; tanggal `YYYY-MM-DD` sah; semua field bermasalah disebut sekaligus; PATCH memeriksa hasil gabungan tersimpan dengan perubahan sehingga field terisi tidak bisa dikosongkan; judul hanya diperiksa bila ikut dikirim), `validateParameterValues` (BR3.4 dan NFR2.41: objek JSON, kunci hanya variabel di snapshot (himpunan variabel diturunkan seperti U2 BR2.4 lewat `stepText`), nilai teks atau null, nilai ≤ 5.000 karakter, total terserialisasi ≤ 50 KB), `validateOrder` (BR3.3: bilangan bulat ≥ 1), `validateAddChecklist` dan `validateBundleItem`, `validateDates` (BR3.7: ISO 8601, himpunan bagian `sentAt`/`executedAt`/`rolledBackAt`, urutan `sentAt <= executedAt <= rolledBackAt`), `validateRollbackNote` (≤ 500, BR3.8), konstanta `MAX_ITEMS_PER_LIST = 200` (NFR2.41), `nextVersionTitle(familyTitle, n)` (BR3.14), dan `canTransition(from, action)` (mesin status BR3.8). `backend/src/rules.ts`: `validateDdclInput`/`validateChecklistInput` skeleton U1 digantikan oleh modul baru (`MAX_PARAMETERS` skeleton dihapus; skeleton dibatasi 17 parameter, U3 memakai batas NFR2.41).
- [x] **Step 7 — `ddclTx`, konfigurasi lock, dan `DdclEventLog`.** `backend/src/ddclTx.ts` baru: `ddclTx(prisma, fn)` membungkus `prisma.$transaction` dengan `{ timeout: 10_000, maxWait: 5_000 }` dan `SET LOCAL lock_timeout = '3s'` di awal; pemetaan galat sesuai Deviasi 2 (memakai ulang `isDeadlock`/`isPoolExhausted` dari `libraryTx.ts`, diekspor); `ServiceBusyError.reason` diperluas dengan `'lock-wait'` dan `'tx-timeout'` di `errors.ts`; satu pengulangan seluruh transaksi untuk deadlock. `backend/src/lockService.ts` baru: `acquireOrRenew` (UPDATE bersyarat atomik BR3.9 dengan jam database, 409 `locked_by_other` memuat nama pemegang dan waktu berakhir, 403 bila bukan Draft), `release` (idempoten, 409 bila pemegang aktif orang lain), `assertLock` (di dalam transaksi: `FOR UPDATE` baris header, 403 bila bukan Draft, 409 `lock_required` atau `locked_by_other`; BR3.10), `lockInfo` (`lockedBy`, `lockExpiresAt`, `lockedByMe`, `renewEveryMs` dari konfigurasi; NFR3.34). `backend/src/ddclEventLog.ts` baru: `logDdclEvent(log, { event, ddclId, userId, fromStatus?, toStatus?, fields? })` berdaftar putih; nama `event` sesuai `observability-design.md` (NFR3.40, NFR2.43).
- [x] **Step 8 — Test logika bisnis** (`tests/u3/ddclRules.test.ts`, `tests/u3/ddclTx.test.ts`, `tests/u3/lockService.test.ts`, `tests/u3/ddclEventLog.test.ts`, `tests/u3/config.test.ts`): header: tepat di batas dan satu di atas (200/201 dan 5.000/5.001), semua field kosong disebut sekaligus, spasi ujung, tanggal tidak sah (30 Februari, format lain), PATCH tidak bisa mengosongkan field wajib, judul turunan revisi tidak dibatasi; `parameterValues`: kunci tak dikenal, nilai bukan teks, 5.001 karakter, total > 50 KB, objek kosong sah; `validateDates`: urutan terlanggar menyebut pasangan, tanggal belum tercapai; `canTransition`: setiap pasangan sah dan tidak sah; `ddclTx`: `55P03` (diprovokasi dengan baris yang dikunci sesi lain dan `lock_timeout` singkat) → 503, deadlock diprovokasi → diulang sekali lalu sukses atau 409, transaksi lewat `timeout` dengan batas diperkecil lewat parameter → 503, kolam habis → 503; lock: ambil/perpanjang/habis/direbut orang lain/lepas idempoten/403 non-Draft, kedaluwarsa dihitung dengan jam database (`lockedAt` diubah ke masa lalu lewat SQL); `DdclEventLog` tidak pernah memuat isi header atau nilai (periksa objek log yang ditulis); `loadConfig`: bawaan 15/5, nilai tidak sah (0, negatif, desimal, `renew * 2 >= ttl`) gagal dengan nama variabel. Jalankan.

### Fase D — Repository / akses data (BR3.1–BR3.12, BR3.14–BR3.16; NFR1.30–NFR1.33, NFR3.30–NFR3.31)

- [x] **Step 9 — Buat, baca, header, lock.** `backend/src/ddclRepository.ts` baru (`createDdclRepository`, digabung ke `repository.ts`): `createDdcl(input, userId)` menggantikan versi skeleton (satu transaksi: header, `familyId = id` (id dibuat di aplikasi), `versionNumber = 1`, dikunci pembuat; BR3.1, BR3.9, BR3.14), `getDdcl(id, userId)` (tiga kueri berindeks tanpa N+1: header + info lock, `ChecklistItem` berurutan, `RollbackItem` berurutan, plus `versions` per `familyId` naik menurut `versionNumber` (BR3.15), `capture.columns` tetap (Step, Actual Time, Capture Before, Capture After; BR3.13), penanda `noRollback` per baris `source=step` tanpa pasangan di snapshot (BR3.6); status keluar sebagai teks Indonesia), `patchHeader` (BR3.1 + `assertLock`), `lock`/`unlock` lewat `LockService`. `getDdclForExport` (U1) dipertahankan dan diperluas agar status baru terbaca benar; `DdclRecord` mendapat `source` pada baris, tanpa mengubah kolom yang dibaca `excel.ts`.
- [x] **Step 10 — Checklist, rollback, bundle.** Dalam `ddclRepository.ts`, semua lewat `ddclTx` + `assertLock` (BR3.10): `addChecklistItem(ddclId, {stepId, order?, parameterValues?})` menggantikan skeleton (snapshot dengan `buildStepSnapshot`; step ber-kind rollback → 400; `order` di luar jangkauan ke akhir; pasangan rollback otomatis ke daftar rollback; 404 bila step tidak ada; batas 200 baris; BR3.2, BR3.3, NFR2.41), `patchChecklistItem` (`order` dan/atau `parameterValues`, penataan rapat satu `UPDATE` set-based; BR3.3, BR3.4), `deleteChecklistItem` (ikut menghapus rollback pasangan lalu merapatkan keduanya; BR3.3, BR3.12), `duplicateChecklistItem` (BR3.5), `installBundle(ddclId, bundleId, order?)` (membaca bundle sesuai U2 BR2.14 dalam transaksi, `createMany` set-based untuk checklist dan rollback bundle, `bundleHasNoRollback`; 404 bila bundle tidak ada; batas 200; BR3.6), `patchRollbackItem` dan `deleteRollbackItem` (BR3.12). Id baris baru dibuat di aplikasi agar `createMany` dan pemetaan `checklistItemId` tidak butuh kueri balik (performance-design).
- [x] **Step 11 — Status, tanggal, versi, hapus.** Dalam `ddclRepository.ts`: `submit` (lock dimiliki, header lengkap BR3.1, UPDATE bersyarat `WHERE status = 'Draft'`, `sentAt` jam database atau tanggal pengguna, lepas lock), `execute`, `rollback` (UPDATE bersyarat pada status yang diharapkan, 409 memuat status saat ini; tanggal otomatis dan boleh diubah; `rollbackNote`; BR3.7, BR3.8), `patchDates` (`FOR UPDATE` baris header di dalam transaksi, urutan terhadap nilai tersimpan, 403 di Draft, tanpa lock edit; BR3.7), `createVersion` (BR3.14: status asal salah → 403; bukan versi tertinggi → 409 `newer_version_exists` dengan id terbaru; transaksi menyalin header, `ChecklistItem`, dan `RollbackItem` (snapshot dan nilai apa adanya, `checklistItemId` dipetakan ke salinan baru, `stepId` null bila step sudah dihapus), judul `"<judul versi 1> v<N>"`, dikunci pembuat; pelanggaran unik → 409 `newer_version_exists`; sisipan set-based), `deleteDdcl` (admin; Draft; 409 bila dikunci orang lain; satu transaksi hapus `RollbackItem`, `ChecklistItem`, `ReleaseHeader`, lalu header; BR3.16). Setiap kejadian berhasil menulis `DdclEventLog` **setelah** transaksi berhasil (`status_changed`, `version_created`, `ddcl_deleted`, `lock_acquired`, `lock_released`, `dates_changed`).
- [x] **Step 12 — Test repository** (`tests/u3/ddclRepository.test.ts`, `tests/u3/checklist.test.ts`, `tests/u3/bundle.test.ts`, `tests/u3/status.test.ts`, `tests/u3/versions.test.ts`, `tests/u3/concurrency.test.ts`): buat (Draft, dikunci pembuat, `familyId = id`), baca (urutan, `versions`, `noRollback`, `capture.columns`, `lockedByMe`), header tak lengkap tidak tersimpan sebagian; checklist: tambah dengan dan tanpa pasangan rollback, `order` di tengah menggeser dan di luar jangkauan ke akhir, step rollback ditolak, step tidak ada 404 tanpa baris tersimpan, variabel tak dikenal 400 dan nilai lama tidak berubah, pindah baris merapatkan posisi tanpa celah atau ganda dan tidak menggeser rollback, duplikasi (baris `source=bundle` tanpa rollback tambahan), hapus baris ikut menghapus rollback pasangan dan merapatkan, hapus rollback bundle satu per satu, baris ke-201 ditolak; bundle: urutan anggota dan rollback sesuai tersimpan, rollback kosong → `bundleHasNoRollback`, bundle tidak ada 404 tanpa apa pun tersimpan; status: jalur penuh Draft → Sudah Dikirim → Tereksekusi → Di-rollback dengan tanggal otomatis, tombol di status salah 409 membawa status saat ini, urutan tanggal bertentangan 400, tanggal di Draft 403, tulis ke non-Draft 403 untuk setiap rute tulis isi, lock habis di tengah simpan 409 `lock_required` tanpa perubahan; versi: judul `"X v2"` dan `"X v3"` dari v2, salinan penuh (snapshot tidak disegarkan dari Library, nilai identik, rollback terpetakan), tanggal dan lock tidak disalin, dari Draft 403, dari versi lama 409 dengan id terbaru, asal tidak berubah; hapus: admin pada Draft, 403 pada non-Draft, 409 bila dikunci orang lain, semua baris anak terhapus; **konkurensi wajib**: dua `submit` serentak → tepat satu berhasil, dua revisi serentak → tepat satu v2 dan satu 409, dua pengambilan lock serentak → satu 409, `PATCH /dates` serentak tidak meloloskan urutan bertentangan, simpan serentak dengan lock habis tidak meloloskan tulisan, tambah step serentak dengan penghapusan step di Library (deadlock lintas Unit) berakhir dengan sukses atau 409 tanpa data setengah jalan. Sesuaikan `tests/u1/repository.test.ts` dan `tests/u1/excel.test.ts` agar membuat DDCL lewat `makeDdcl` dengan header sah. Jalankan.

### Fase E — API / endpoint (Contract 3; BR3.1–BR3.17; NFR1.30–NFR1.33, NFR2.40–NFR2.45, NFR2.50, NFR3.32)

- [x] **Step 13 — Rute U3 dan peta role.** `backend/src/ddclRoutes.ts` baru: semua rute pada tabel Deviasi 1 di bawah `/api/v1/ddcls` (`POST /ddcls`, `GET /ddcls/:id`, `PATCH /ddcls/:id`, `DELETE /ddcls/:id`, `POST` dan `DELETE /ddcls/:id/lock`, `POST /ddcls/:id/checklist-items`, `PATCH` dan `DELETE /ddcls/:id/checklist-items/:itemId`, `POST .../:itemId/duplicate`, `POST /ddcls/:id/bundle-items`, `PATCH` dan `DELETE /ddcls/:id/rollback-items/:rid`, `POST /ddcls/:id/submit`, `/execute`, `/rollback`, `PATCH /ddcls/:id/dates`, `POST /ddcls/:id/versions`); `POST /capture-notes` **tidak dibangun** (BR3.13). Rute tulis memakai instans `createWriteLimiter()` kedua (`ddclLimiter`, `onRequest` dan `onResponse`/`onRequestAbort` seperti `libraryRoutes.ts`; NFR2.45) dan batas badan 256 KB per rute (`bodyLimit`; NFR2.41). `backend/src/roles.ts`: setiap rute baru didaftarkan di `ROUTE_ROLES` sesuai Deviasi 1 (`DELETE /ddcls/:id` admin; GET viewer; sisanya editor; rute lama `POST /ddcls` dan `POST /ddcls/:id/checklist-items` tetap editor). `backend/src/app.ts`: `POST /ddcls` dan `POST /ddcls/:id/checklist-items` skeleton dipindahkan ke `ddclRoutes.ts`; `registerDdclRoutes(api, { repo, limiter: opts.ddclLimiter ?? createWriteLimiter() })`; `BuildAppOptions.ddclLimiter` untuk test; error handler: 409 diberi kode (`lock_required`, `locked_by_other` dengan pemegang, `newer_version_exists` dengan id terbaru, `status_conflict` dengan status saat ini) lewat kelas `DdclConflictError` baru, 403 DDCL read-only dengan pesan BR3.11, 503 `lock-wait`/`tx-timeout` memakai respons `service_busy` yang ada.
- [x] **Step 14 — Test API** (`tests/u3/ddclApi.test.ts`, `tests/u3/lockApi.test.ts`, `tests/u3/statusApi.test.ts`, `tests/u3/versionApi.test.ts`, `tests/u3/routeRoles.test.ts`, `tests/u3/writeLimiter.test.ts`, `tests/u3/logging.test.ts`): setiap rute pada tabel Deviasi 1 menjawab sesuai kolom role, status, dan lock (viewer 403 pada tulis, editor 403 pada `DELETE /ddcls/{id}`, admin 204), kode kesalahan 409 dibedakan dan memuat pemegang atau status, 400 menyebut semua field, badan > 256 KB 413, `POST /capture-notes` tidak ada (404), **setiap rute terdaftar punya deklarasi role** (test NFR5.20 yang ada tetap hijau dan mencakup rute U3), pembatas tulis U3 terpisah dari Library (menahan 4 tulis DDCL tidak menolak tulis Library, dan sebaliknya; 5 tulis DDCL serentak → tepat satu 503 dengan `Retry-After`), `renewEveryMs` ada di info lock, respons `GET` memuat `versions` dan `capture.columns`, log tidak memuat isi header atau nilai (kecuali nama field `dates_changed`) dan memuat `event` sesuai `observability-design.md`, `POST /ddcls` tanpa header lengkap 400 dengan daftar field. Sesuaikan `tests/u1/api.test.ts` (header sah, `createdBy`), `tests/u2/*Api.test.ts` bila membuat DDCL, dan `tests/u4/routeRoles.test.ts` (peta rute bertambah). Jalankan.

### Fase F — Frontend (AC2.1.1–AC2.4.1, AC3.1.1–AC3.2.2, AC6.1.1–AC6.1.2; NFR3.32 sebagai kenyamanan)

- [x] **Step 15 — Klien API dan lock.** `frontend/src/api.ts`: tipe `Ddcl` diperluas (`status`, tanggal, `versions`, `lock`, `capture`, `checklistItems[]` dengan `source`/`noRollback`, `rollbackItems[]`), `ApiError` membawa `code` dan data 409; fungsi `getDdcl`, `patchHeader`, `lockDdcl`, `unlockDdcl`, `addChecklistItem` (menggantikan skeleton), `patchChecklistItem`, `deleteChecklistItem`, `duplicateChecklistItem`, `installBundle`, `patchRollbackItem`, `deleteRollbackItem`, `submitDdcl`, `executeDdcl`, `rollbackDdcl`, `patchDates`, `createVersion`, `deleteDdcl`; tanpa retry otomatis selain `GET` (kontrak). `frontend/src/useDdclLock.ts` baru: mengambil lock saat Edit, memperpanjang tiap `renewEveryMs` dari backend selama tab terbuka, mencoba lagi pada interval berikutnya bila gagal dan memberi peringatan setelah dua kegagalan beruntun, melepas lewat `DELETE` saat menutup dengan benar, dan mengekspos status (`holding`, `lost`, `heldByOther`) (BR3.9, nfr-design Q4).
- [x] **Step 16 — Layar edit DDCL.** `frontend/src/screens/DdclEditorScreen.tsx` baru (memecah `ComposeScreen.tsx`, yang dipertahankan sebagai form Buat DDCL dengan semua field wajib dan `data-testid` lama): header (semua field, kesalahan 400 menyebut semua field sekaligus dan isian tetap), tabel checklist (kolom isian dari variabel `{nama}` lewat `stepText`, pindah ke atas/bawah, duplikasi, hapus, tambah step di posisi dipilih, pasang bundle dengan pemberitahuan `bundleHasNoRollback`, penanda Belum ada rollback), tabel rollback terpisah (urut, isi, hapus), bagian Checklist Capture sebagai tabel kosong berkolom template, tombol Tandai Sudah Dikirim / Tereksekusi / Rollback (tanggal terisi otomatis, bisa diubah sebelum konfirmasi; catatan rollback opsional), perbaikan tanggal, Buat Versi Baru, dropdown `versions` (membuka DDCL milik id itu), Hapus (hanya admin, konfirmasi menyebut judul), mode baca dengan pemberitahuan pemegang lock dan waktu berakhir (AC6.1.1), spanduk "Lock habis atau diambil orang lain" dengan tombol **Ambil lock lagi** (isian tetap, Simpan ditekan ulang manual), pesan 503 "server sibuk" tanpa menghilangkan isian. Tombol tulis disembunyikan untuk viewer dan tombol hapus kecuali admin (kenyamanan; penegakan di backend). `frontend/src/App.tsx`: menyimpan DDCL aktif (id) dan membuka `DdclEditorScreen` setelah Buat DDCL atau Buat Versi Baru. `data-testid` pada semua elemen interaktif; teks dirender sebagai node teks React.
- [x] **Step 17 — Test frontend** (`tests/u3/compose.test.tsx`, `tests/u3/editor.test.tsx`, `tests/u3/lock.test.tsx`, `tests/u3/status.test.tsx`, `tests/u3/versions.test.tsx`, `tests/u3/api.test.ts`, `tests/u3/mock.ts`): Buat DDCL dengan header tak lengkap menampilkan semua field kosong dan mempertahankan isian; editor: tambah step menampilkan kolom variabel dan penanda Belum ada rollback, nilai disimpan terpisah, pindah dan duplikasi memanggil rute benar, hapus baris menghilangkan rollback pasangannya, pasang bundle menampilkan pemberitahuan rollback kosong; capture menampilkan tabel kosong berkolom template; lock: mode baca saat orang lain memegang, perpanjangan terjadi tiap `renewEveryMs` (timer palsu), dua kegagalan beruntun menampilkan peringatan, 409 `lock_required` menampilkan spanduk dengan tombol Ambil lock lagi dan isian tetap, tidak ada simpan ulang otomatis; status: tombol sesuai status, tanggal terisi dan bisa diubah, 409 menampilkan status saat ini; versi: dropdown dari versi pertama sampai terakhir membuka DDCL yang dipilih, 409 menautkan versi terbaru; hapus hanya terlihat admin dan butuh konfirmasi bernama; viewer tanpa tombol tulis; 503 menampilkan "server sibuk" tanpa menghilangkan isian. Sesuaikan `tests/u1/app.test.tsx` dan `tests/u2/*` bila memakai alur Compose lama. Jalankan.

### Fase G — Lingkungan, infrastruktur, dan beban

- [x] **Step 18 — Compose, env, dan README.** `docker-compose.yml` service `backend`: `LOCK_TTL_MINUTES: ${LOCK_TTL_MINUTES:-15}` dan `LOCK_RENEW_MINUTES: ${LOCK_RENEW_MINUTES:-5}`; `connection_limit` di `DATABASE_URL` diperiksa dan dinaikkan ke 14 bila 10 (Deviasi 4). `.env.example`: kedua variabel dengan komentar (interval harus kurang dari separuh batas) dan nilai `connection_limit`. `README.md`: variabel lock, kebijakan lock dan versi singkat, resep `grep` untuk kejadian `DdclEventLog` (sesuai `monitoring-design.md`), prosedur pemulihan dari cadangan pra-migrasi untuk migrasi U3 beserta peringatan `BACKUP_KEEP`. `backend/scripts/start-prod.sh`, `backend/Dockerfile`, dan `.github/workflows/ci.yml` **tidak berubah**: suite biasa sudah menjalankan `tests/u3` dan migrasi uji (global setup).
- [x] **Step 19 — Test beban U3** (`backend/tests/load/ddcl.load.test.ts`; `vitest.load.config.ts` sudah menyertakan folder itu): (1) tipikal: seed 2.000 DDCL lewat `INSERT ... SELECT` (sebagian kecil, beberapa 200 + 200 baris bernilai kecil), 20 pengguna serentak dalam gelombang 4 tulis sekaligus; p95 baca dan simpan satu baris < 2 detik (NFR1.30, NFR1.32), buat versi dan pasang bundle < 3 detik (NFR1.31), tambahan pemeriksaan lock ≤ 50 ms (NFR1.33), dan 503 hanya muncul bila > 4 serentak; (2) kasus terburuk: satu DDCL 200 + 200 baris × sekitar 50 KB `parameterValues` dibuat test itu sendiri; baca, salin versi baru, dan pasang bundle harus selesai di bawah 10 detik tanpa galat dan waktunya dicatat (NFR1.34); bila gagal, laporkan dan turunkan batas NFR2.41 sebagai perubahan yang dicatat, **tanpa melonggarkan ambang**. Ikut dijalankan `load-test.yml` mingguan (Deviasi 3) dan bisa dijalankan manual.

### Fase H — Dokumentasi dan keterlacakan

- [x] **Step 20 — Kontrak.** `aidlc/.../inception/contract-design/contract-summary.md`: Contract 3 diperbarui (rute baru, dua status baru, kode 409, `renewEveryMs`, `versions`, `capture.columns`, `POST /capture-notes` tidak dibangun). **Pembaruan `requirements.md`, `unit-of-work.md`, dan `stories.md` untuk dua status baru bukan bagian rencana ini**: artefak Inception yang sudah disetujui itu dikerjakan sebagai langkah terpisah yang meminta persetujuan Anda.
- [x] **Step 21 — Ringkasan dan keterlacakan.** `code-summary.md`, `source-manifest.json`, `traceability.json` (lewat `aidlc engine sensor-traceability`, `OK` hanya untuk berkas nyata di workspace; AC2.4.1 `Deferred` sebagian karena Capture hanya tabel kosong, BR3.13), dengan catatan test yang ditulis tetapi tidak dijalankan di tahap ini (mis. test beban penuh dan migrasi pada salinan data nyata).

## Story ke langkah

| Story / AC / Aturan | Langkah |
|---|---|
| AC2.1.1, AC2.1.2 (buat DDCL, header wajib) | 3, 6, 9, 13, 16 |
| AC2.2.1, AC2.2.2, AC2.2.3 (tambah, urutkan, duplikasi, isi) | 6, 10, 13, 16 |
| AC2.3.1 (rollback dan bundle) | 3, 10, 16 |
| AC2.4.1 (Capture, tabel kosong) | 9, 16 |
| AC3.1.1 (status dan tanggal) | 3, 6, 11, 13, 16 |
| AC3.2.1, AC3.2.2 (versi baru) | 3, 11, 13, 16 |
| AC6.1.1, AC6.1.2 (lock dan mode baca) | 1, 7, 9, 15, 16 |
| BR3.1, BR3.4 (header, nilai isian) | 6, 9, 10 |
| BR3.2, BR3.3, BR3.5, BR3.6, BR3.12 (baris, posisi, rollback, bundle) | 3, 10 |
| BR3.7, BR3.8, BR3.11 (tanggal, status, read-only) | 6, 11, 13 |
| BR3.9, BR3.10 (lock, transaksi) | 1, 7, 9, 10 |
| BR3.13, BR3.15 (Capture, bentuk versi) | 9, 13 |
| BR3.14, BR3.16, BR3.17, BR3.18 (versi, hapus, role, migrasi) | 3, 4, 11, 13 |
| NFR1.30–NFR1.35 | 10, 11, 12, 19 |
| NFR2.40–NFR2.45, NFR2.50, NFR2.51 | 6, 7, 13, 14 |
| NFR3.30–NFR3.35, NFR3.40 | 1, 4, 7, 11, 18 |
| NFR4.30–NFR4.32 | 3, 4, 5, 11 |

## Assumptions

- Indeks `ChecklistItem.ddclId` dan `RollbackItem.ddclId` (Step 3): tiap pembacaan DDCL mengambil baris menurut `ddclId`; Postgres tidak memberi indeks otomatis pada kolom foreign key, dan NFR hanya menyebut indeks `familyId` dan `parentDdclId`. Tanpa indeks ini pembacaan memindai seluruh tabel baris. Murah dan mudah dihapus.
- Indeks `RollbackItem.checklistItemId` (Step 3): menghapus `ChecklistItem` meng-cascade ke `RollbackItem` lewat kolom ini; tanpa indeks setiap hapus memindai tabel rollback.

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
