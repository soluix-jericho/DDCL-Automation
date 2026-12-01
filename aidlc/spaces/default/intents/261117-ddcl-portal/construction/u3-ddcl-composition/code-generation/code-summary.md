# Code Summary — u3-ddcl-composition

## Sources

- [memory] `code-generation-plan.md` (21 langkah, disetujui) dan `unit-test-instructions.md`.
- [memory] Laporan pembangun (developer agent) atas hasil kerja dan test yang dijalankannya di Docker Compose; angka di bawah adalah angka dari laporan itu, belum dijalankan ulang oleh conductor.

## Files created / modified

Daftar lengkap ada di `source-manifest.json`. Ringkasnya:

- **Backend baru**: `ddclRules.ts`, `ddclTx.ts`, `lockService.ts`, `ddclEventLog.ts`, `ddclRepository.ts`, `ddclRoutes.ts`; migrasi `20261201000000_u3_ddcl_composition`.
- **Backend diubah**: `schema.prisma`, `app.ts`, `config.ts`, `errors.ts`, `libraryTx.ts` (ekspor `isPoolExhausted`), `repository.ts`, `roles.ts`, `rules.ts`, `server.ts`, `stepSnapshot.ts` (ekspor `withoutPair`).
- **Frontend**: `DdclEditorScreen.tsx` dan `useDdclLock.ts` baru; `App.tsx`, `api.ts`, `ComposeScreen.tsx`, `ExportScreen.tsx` diubah.
- **Konfigurasi dan dokumen**: `docker-compose.yml` (`LOCK_TTL_MINUTES`, `LOCK_RENEW_MINUTES`), `.env.example` (kedua variabel; `connection_limit` 10 → 14), `README.md`, `contract-summary.md` (Contract 3 ditulis ulang).
- **Test**: `backend/tests/u3/` (20 berkas, 147 test, angka dari run reviewer), `frontend/tests/u3/` (6 berkas, 41 test), `backend/tests/load/ddcl.load.test.ts`; test U1, U2, U4 disesuaikan (header sah, `makeDdcl`, `parameterValues` sesuai variabel step), tidak dilonggarkan. Tidak ada dependensi baru.

## Key implementation decisions

- Rantai pemeriksaan per rute (status dan lock) mengikuti tabel Deviasi 1 di rencana, bukan langkah 5 `security-design.md`.
- `ddclTx` membungkus transaksi (timeout 10 detik, maxWait 5 detik, `lock_timeout` 3 detik); `55P03` dan transaksi kedaluwarsa menjadi 503, deadlock diulang sekali lalu 409.
- Pembatas tulis DDCL adalah instans terpisah dari Library (4 serentak, 503).
- Kejadian dicatat lewat `DdclEventLog` berdaftar putih setelah transaksi berhasil; tidak ada jenis audit baru di tabel `AuditEvent` U4.
- Tidak ada rute daftar `GET /ddcls` (milik U5) dan tidak ada `POST /capture-notes` (BR3.13).

## Test coverage summary

Dijalankan oleh pembangun lewat `docker compose run --rm`:

- Backend suite penuh (U1+U2+U3+U4, dengan coverage): 59 berkas, 606 test lulus; coverage baris 98,33% (lantai 80% tidak diubah). Lint dan `tsc --noEmit` bersih.
- Frontend suite penuh: 19 berkas, 149 test lulus; coverage baris 98,12%. `tsc --noEmit`, eslint, dan `vite build` bersih.
- Test beban U3 (4 test lulus, ambang tidak dilonggarkan, 2.000 DDCL): p95 baca DDCL 200+200 baris 85 ms (batas 2.000), simpan satu baris gelombang 4 21 ms (2.000), pasang bundle 27 ms (3.000), versi baru 160 ms (3.000), `assertLock` 5 ms (50). Kasus terburuk (200+200 baris, sekitar 49 KB per baris, sekali jalan, batas 10.000 ms): baca 386 ms, buat versi 1.281 ms, pasang bundle 26 ms.

## Tests written but not executed in this stage

- `docker compose build backend frontend` dan `npm run build` backend (`tsconfig.build.json`) tidak dijalankan; test dijalankan dengan `src`, `tests`, dan `prisma` di-mount, bukan dari image yang dibangun ulang.
- Pemeriksaan manual dua browser (lock, mode baca, kedaluwarsa 15 menit) dan migrasi pada salinan data nyata belum dilakukan; migrasi hanya diuji pada tabel buatan berbaris bentuk lama.
- Test "lima tulis serentak" menegaskan paling banyak satu 503 (bukan tepat satu) agar tidak flaky.
- Pengukuran NFR1.33 memakai `assertLock` terisolasi, bukan selisih dua permintaan penuh.

## Deviations from the plan

- `ChecklistItem.rollbackItems` ditulis one-to-many (`RollbackItem[]`), bukan `RollbackItem?`: relasi one-to-one di Prisma mewajibkan `@unique` pada `checklistItemId`, elemen data-model di luar rencana. `rollbackItemId` dibaca dari `rollbackItems[0]`.
- 403 read-only memakai kode `error: 'read_only'` (bukan `forbidden`) agar frontend menampilkan pesan BR3.11 tanpa mengubah test U4 yang memaksa pesan 403 generik; dipakai juga untuk `versions` dari Draft, `PATCH /dates` di Draft, dan `DELETE` non-Draft.
- `submit` pada DDCL non-Draft menjawab 409 `status_conflict` (BR3.8), bukan 403 seperti rute tulis lain di tabel Deviasi 1.
- Nama method repo `acquireLock` dan `releaseLock` (nama `unlock` sudah dipakai repo akun U4); status keluar sebagai teks Indonesia lewat `statusLabel`; respons GET menambah `variables` per baris (diturunkan dari snapshot).
- `rules.ts`: `validateDdclInput`, `validateChecklistInput`, dan `MAX_PARAMETERS` skeleton U1 dihapus (diganti `ddclRules.ts`); test skeleton di `tests/u1/rules.test.ts` dihapus, padanannya ada di `tests/u3/ddclRules.test.ts`.
- Test dijalankan lewat mount, bukan image yang dibangun ulang (lihat di atas).
- Perubahan status (`submit`, `execute`, `rollback`) memakai `SELECT ... FOR UPDATE` pada baris header lalu `UPDATE` yang memeriksa status di dalam transaksi yang sama, bukan satu `UPDATE ... WHERE status = <diharapkan>`; hasilnya setara (tepat satu dari dua permintaan serentak berhasil, yang lain 409, diuji di `tests/u3/concurrency.test.ts`), tetapi bentuknya berbeda dari kata-kata BR3.8 dan NFR3.31.
- Setelah review: `DdclEditorScreen.saveHeader` kini mengirim `title` hanya bila berubah, supaya judul turunan versi (`"<judul v1> vN"`, tidak dibatasi 200 karakter menurut BR3.14) tidak ditolak 400 saat header disimpan; ada satu test baru untuk itu.
- Setelah review: `security-design.md` (rantai pemeriksaan per rute), `reliability-design.md` (pemetaan galat), `infrastructure-specification.md` (kolam koneksi), dan `cicd-pipeline.md` (test beban ikut run mingguan) diperbarui agar sesuai dengan yang dibangun.
- Belum diperbaiki: jalur galat tak terduga (`logBoundaryError`) mencatat objek `err` utuh dan belum ada test yang memastikan galat Prisma tidak membawa nilai isian ke log (NFR2.43); test "lima tulis serentak" menegaskan paling banyak satu 503, bukan tepat satu.
- `connection_limit` dinaikkan ke 14 hanya di `.env.example`; `.env` lokal tidak diubah dan masih 10 sampai Anda mengubahnya sendiri.

## Catatan

- AC2.4.1 hanya sebagian (Capture tabel kosong sesuai keputusan Q6 dan Q12).
- Dua status baru melampaui `requirements.md` FR6, `unit-of-work.md`, dan `stories.md`; artefak itu belum diperbarui dan butuh persetujuan Anda.
- Migrasi U3 belum pernah dijalankan pada data produksi nyata.

## Assumptions & Open Questions

None.
