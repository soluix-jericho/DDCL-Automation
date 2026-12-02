## Review

**Verdict:** READY
**Reviewer:** aidlc-architecture-reviewer-agent
**Date:** 2026-12-02
**Iteration:** 1
**Verdict Dictated:** no

### Findings

| ID | Severity | Location | Finding | Required action | Status |
|---|---|---|---|---|---|
| R-01 | Major | backend/tests/u5/logging.test.ts > test "never writes the search text, a title or a step name anywhere in the log, on any path" (baris 62-77) | Test ini kosong untuk jalur 200, 400, dan 500. Fungsi `start()` (baris 13-20) mengosongkan `out = ''`, dan test memanggil `start({ statementTimeoutMs: 1 ... })` setelah ketiga jalur itu dan sebelum `expect(out).not.toMatch(/RAHASIA/)`. Jadi hanya jalur 503 yang benar-benar diperiksa. Test saya jalankan di image backend dan lulus, tetapi lulusnya karena itu. Padahal jalur 500 sebenarnya mencatat pesan galat utuh: `logBoundaryError` (backend/src/app.ts:100) menulis `err` (message dan stack) dan test itu sendiri melempar `Error('unexpected RAHASIA123')`. Kondisi mengikat (1), "query string tidak bocor di semua jalur termasuk penangan galat app.ts", jadi belum terbukti. Path memang sudah tanpa query, tetapi isi pesan galat tidak dibatasi. | Periksa `out` setelah tiap permintaan (200, 400, 500, 503) sebelum `start()` dipanggil lagi, atau pisahkan menjadi satu test per jalur. Untuk jalur 500 daftar, putuskan: tidak mencatat `err.message` untuk rute ini (cukup `errorClass`), atau perlihatkan lewat test bahwa pesan galat yang mungkin berisi parameter tidak sampai ke log. | New |
| R-02 | Minor | backend/src/reportRoutes.ts:88-92 (hook `onRequest` batas URL 2 KB) | Penolakan 400 karena URL lebih dari 2.048 karakter dilempar dari hook sebelum handler, jadi berada di luar `try/finally` yang menulis `ddcl.list` (baris 105-123). Jalur gagal ini tidak punya baris `ddcl.list`, bertentangan dengan kondisi (2). Urutan hook (sesi dulu, lalu batas URL) sudah benar. | Tulis baris `ddcl.list` dengan `status` 400 untuk jalur ini juga, atau pindahkan pemeriksaan ke dalam handler. Tambahkan test yang memeriksa barisnya. | New |
| R-03 | Minor | backend/src/sessionGate.ts > fungsi `deny()` (field `route: ... ?? request.url`) | Bila rute tidak cocok (mis. `/api/v1/ddcls/?search=...` dengan garis miring akhir, tanpa sesi), `routeOptions.url` kosong dan `request.url` lengkap dengan query string masuk ke baris `access_denied`. Ini satu jalur kebocoran query yang tidak ditutup `pathOnly`. | Pakai path tanpa query pada fallback itu (`pathOnly(request.url)`), tambahkan test untuk 401 pada URL tidak cocok yang membawa query. | New |
| R-04 | Minor | backend/src/reportRepository.ts:20-35 (`toReportFailure`) | Pemetaan P2028, kolam habis (`isPoolExhausted`), dan `isConnectionError` ke 503 tidak punya test. Hanya jalur 57014 nyata (statement_timeout 1 ms) yang diuji. Kondisi (3) dipenuhi oleh kode tetapi tidak terjaga oleh test. | Tambahkan test unit untuk `toReportFailure` dengan galat Prisma P2028, P2010 dengan `meta.code` 57014, P2024/kolam habis, dan galat koneksi, masing-masing menjadi `ServiceBusyError` dengan alasan yang benar. | New |
| R-05 | Minor | frontend/src/screens/DashboardScreen.tsx:45-57 | Tanggal tabel selalu diformat Asia/Jakarta, sedangkan batas hari filter memakai `REPORT_TIMEZONE`. Bila nilai itu diubah, tanggal yang terlihat dan hasil filter bisa berselisih sehari. Dengan bawaan Asia/Jakarta, dan karena NFR meminta format yang sama dengan editor U3, ini cacat kecil. | Catat di README/`.env.example` bahwa `REPORT_TIMEZONE` harus tetap Asia/Jakarta sampai tampilan dibuat mengikutinya, atau ekspos zona itu ke frontend. | New |
| R-06 | Minor | frontend/src/screens/DashboardScreen.tsx:165-170 | Bila permintaan pertama dijawab 400, `data` masih null: layar hanya menampilkan pesan filter dan tidak ada tombol atau keadaan lain. | Tampilkan juga tombol "Hapus semua filter" pada keadaan `filterError`. | New |
| R-07 | Minor | aidlc/spaces/default/intents/261117-ddcl-portal/construction/u5-portal-reporting/code-generation/code-summary.md > Tests written but not executed | `shellcheck` tidak dijalankan dan cakupan per-berkas `reportRepository`, `reportEventLog`, `DashboardScreen` terhadap target 85% belum diukur (hanya total 98,5% dan 98,9%). | Jalankan `shellcheck` atau catat sebagai risiko yang diterima, dan ukur cakupan per berkas sebelum merge. | New |

### Validation Tool Results

| Tool | Result | Interpretation |
|---|---|---|
| `vitest run tests/u5/logging.test.ts` (image backend, bind mount kode, PostgreSQL Compose) | PASS, 7 test | Lulus, tetapi test "any path" kosong untuk 200/400/500 (lihat temuan Major). |
| Pemeriksaan statis kondisi (3)-(10) | Sesuai | Pemetaan 57014/P2010/P2028/kolam/koneksi ke 503; hook sesi lalu URL 2 KB; pemecah seri `order` lalu `id` dan `createdAt`/`familyId`; `REPEATABLE READ` + `READ ONLY` dan maks 5 pembacaan; `GET /ddcls` viewer di `ROUTE_ROLES`; filter tanggal di `REPORT_TIMEZONE` dengan batas atas eksklusif; escape LIKE; serializer daftar putih; `no-store`; migrasi hanya `CREATE INDEX`; load test menghapus hanya baris berawalan `rl`; frontend memakai teks React (tanpa HTML), debounce 300 ms, `AbortController`, dan penyesuaian halaman melewati akhir. |
| Suite lengkap, tsc, eslint, load test | Tidak dijalankan ulang oleh peninjau | Memakai laporan pembangun (703 test backend, 187 frontend, p95 359 ms). |

### Summary

Desain dan kode memenuhi hampir semua kondisi mengikat, dan tidak ada temuan Critical. Satu Major: bukti kondisi (1) lemah karena test kebocoran log dikosongkan sebelum diperiksa, sedangkan jalur galat 500 mencatat pesan galat utuh; perbaiki test itu dan putuskan penanganan pesan galat rute daftar.
