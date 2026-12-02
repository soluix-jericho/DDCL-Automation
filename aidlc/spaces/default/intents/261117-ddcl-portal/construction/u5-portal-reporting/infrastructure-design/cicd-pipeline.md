# Infrastructure Design — u5-portal-reporting — CI/CD Pipeline

## Sources

- [Q2] `start-prod.sh` tidak berubah; CI mendapat satu test migrasi indeks.
- [Q3] Test beban daftar di `backend/tests/load`, manual di Build and Test dan ikut run mingguan.
- [Q1] Variabel laporan di Compose dan `.env.example`.
- [memory] U1 sampai U4 `cicd-pipeline.md`: GitHub Actions, CI saja tanpa CD, deployment manual `docker compose up --build`, rollback lewat `git revert` dan pemulihan dari dump pra-migrasi; `load-test.yml` mingguan menjalankan `npm run test:load` yang memuat semua berkas di `backend/tests/load`; `team.md` ## Testing Posture (coverage baris 80% per app).
- [memory] `nfr-requirements/tech-stack-decisions.md` NFR5.40: daftar test wajib U5.

## Stages (CI)

Workflow `ci.yml` U1–U4 tetap, dengan penambahan ini:

| Order | Stage | Command (indikatif) | Gate |
|---|---|---|---|
| 1 | Install | `npm ci` per app dari lockfile (tidak ada paket baru di U5) | Lockfile tidak sinkron → gagal |
| 2 | Lint dan type-check | ESLint, `tsc --noEmit` | Ada error → memblokir PR |
| 3 | Migrate (backend) | `prisma migrate deploy` ke database uji yang berisi data U3 dan U4; test migrasi menegaskan indeks `createdAt` dan `status` terpasang, jumlah dan isi baris DDCL tidak berubah, dan `schema.prisma` sama dengan hasil migrasi (tanpa drift) | Migrasi gagal, data berubah, drift, atau indeks hilang → memblokir PR |
| 4 | Test | Vitest dengan coverage per app (variabel uji sekali pakai, `REPORT_TIMEZONE` bawaan dan satu nilai lain untuk test batas hari). Seluruh suite U1–U4 berjalan ulang (regresi). Test wajib NFR5.40, termasuk test deklarasi role (`GET /ddcls` viewer), test `loadReportConfig` (zona tidak sah dan batas waktu terbalik gagal start), test log (nilai pencarian tidak muncul di log, termasuk jalur timeout dan galat), dan test komponen layar | Coverage baris < 80% per app atau test gagal → memblokir PR |
| 5 | Build | Build backend dan frontend | Gagal build → memblokir PR |

**Test beban (Q3 A):** `backend/tests/load/report.load.test.ts` membuat seed 2.000 DDCL (termasuk keluarga berversi banyak) di database uji terpisah dari data pengguna, lalu 20 pengguna serentak menjalankan campuran daftar tanpa filter, cari judul, filter status, filter tanggal (dibuat dan dikirim), semua urutan, dan halaman ke-2 sampai ke-60; p95 dibandingkan dengan NFR1.40 dan jumlah pembacaan database untuk halaman 1 baris dan 25 baris dibandingkan dengan NFR1.42. Dijalankan manual di Build and Test lewat `docker compose run --rm backend npx vitest run -c vitest.load.config.ts tests/load/report.load.test.ts`. Karena `vitest.load.config.ts` memuat semua berkas di `tests/load/**` dan `load-test.yml` mingguan menjalankan `npm run test:load`, skenario ini **ikut run mingguan** tanpa perubahan workflow; bukan gerbang otomatis `ci.yml`.

## Deployment (manual, lokal)

1. Pastikan `.env` ada (salin `.env.example`); `REPORT_TIMEZONE`, `REPORT_STATEMENT_TIMEOUT_MS`, `REPORT_TX_TIMEOUT_MS` opsional (bawaan `Asia/Jakarta`, 5000, 6000).
2. `docker compose up --build`. `start-prod.sh` membuat cadangan bila ada migrasi tertunda pada database berisi, menjalankan migrasi U5 (dua indeks), lalu server.
3. Buka frontend: Dashboard menjadi halaman awal; periksa daftar, filter, cari, urutan, dan membuka DDCL dari baris.

## Rollback

- Kode: `git revert` lalu `docker compose up --build`.
- Data: migrasi U5 tidak mengubah data, sehingga cukup `DROP INDEX` untuk kedua indeks (atau biarkan; tidak berbahaya). Pemulihan penuh dari dump pra-migrasi (prosedur U2 di README) hanya perlu bila migrasi gagal di tengah dan mengembalikan DDCL yang dibuat setelah deploy ikut hilang; dump itu bertahan selama masih termasuk `BACKUP_KEEP` (bawaan 10) dump terbaru.

## Secrets management

U5 tidak menambah rahasia. Variabel laporan bukan rahasia. Kredensial tetap hanya di `.env` lokal (gitignored) dan environment container; CI memakai nilai uji sekali pakai.

## Assumptions & Open Questions

None.
