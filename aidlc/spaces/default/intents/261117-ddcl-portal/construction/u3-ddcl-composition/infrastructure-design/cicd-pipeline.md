# Infrastructure Design — u3-ddcl-composition — CI/CD Pipeline

## Sources

- [Q2] `start-prod.sh` tidak berubah; CI mendapat satu test migrasi dari data bentuk lama.
- [Q3] Test beban U3 di `tests/load`, manual di Build and Test.
- [Q1] Variabel lock di Compose dan `.env.example`.
- [memory] U1, U2, dan U4 `cicd-pipeline.md`: GitHub Actions, CI saja tanpa CD, deployment manual `docker compose up --build`, rollback lewat `git revert` dan pemulihan dari dump pra-migrasi; `team.md` ## Testing Posture (coverage baris 80% per app).

## Stages (CI)

Workflow `ci.yml` U1–U4 tetap, dengan penambahan ini:

| Order | Stage | Command (indikatif) | Gate |
|---|---|---|---|
| 1 | Install | `npm ci` per app dari lockfile (tidak ada paket baru di U3) | Lockfile tidak sinkron → gagal |
| 2 | Lint dan type-check | ESLint, `tsc --noEmit` | Ada error → memblokir PR |
| 3 | Migrate (backend) | `prisma migrate deploy` ke database uji; test migrasi mengisi baris `DdclDocument` bentuk lama (sebelum U3), menjalankan migrasi U3, lalu menegaskan `familyId = id`, `versionNumber = 1`, tidak ada data hilang, constraint unik `(familyId, versionNumber)` dan constraint urutan tanggal terpasang, dan `schema.prisma` sama dengan hasil migrasi (tanpa drift) | Migrasi gagal, data hilang, drift, atau constraint hilang → memblokir PR |
| 4 | Test | Vitest dengan coverage per app (variabel uji sekali pakai, `LOCK_TTL_MINUTES` dan `LOCK_RENEW_MINUTES` bawaan). Seluruh suite U1–U4 berjalan ulang (regresi). Test wajib NFR5.30 termasuk test deklarasi role per rute U3, konkurensi status dan versi, lock habis di tengah simpan, dan validasi `loadLockConfig` (interval ≥ separuh batas gagal start) | Coverage baris < 80% per app atau test gagal → memblokir PR |
| 5 | Build | Build backend dan frontend | Gagal build → memblokir PR |

**Test beban:** skenario U3 ditambahkan ke `tests/load`: (1) tipikal, 2.000 DDCL dan 20 pengguna serentak dalam gelombang 4 tulis sekaligus, memeriksa p95 NFR1.30–NFR1.33 dan bahwa 503 hanya muncul bila lebih dari 4 serentak; (2) kasus terburuk, satu DDCL 200 + 200 baris × ~50 KB yang dibuat test itu sendiri di database uji terpisah, memeriksa baca, salin versi baru, dan pasang bundle selesai di bawah batas transaksi 10 detik tanpa galat. Berkasnya `backend/tests/load/ddcl.load.test.ts` (bukan `tests/load` di akar). Dijalankan manual lewat `docker compose run --rm backend npx vitest run -c vitest.load.config.ts tests/load/ddcl.load.test.ts` di Build and Test; bukan gerbang otomatis `ci.yml`. **Koreksi terhadap Q3 A:** `backend/vitest.load.config.ts` memuat semua berkas di `tests/load/**` dan `load-test.yml` mingguan menjalankannya lewat `npm run test:load`, sehingga skenario U3 **ikut run mingguan** tanpa perubahan workflow (tidak ada cara memasukkannya ke folder itu tanpa ikut terpilih). Kegagalannya terlihat di run mingguan atau saat dijalankan manual.

## Deployment (manual, lokal)

1. Pastikan `.env` ada (salin `.env.example`); `LOCK_TTL_MINUTES` dan `LOCK_RENEW_MINUTES` opsional (bawaan 15 dan 5).
2. `docker compose up --build`. `start-prod.sh` membuat cadangan bila ada migrasi tertunda pada database berisi, menjalankan migrasi U3 (satu transaksi), lalu server.
3. Buka frontend, buat DDCL dan periksa lock serta perubahan status.

## Rollback

- Kode: `git revert` lalu `docker compose up --build`.
- Data: pulihkan dari dump pra-migrasi (prosedur U2 di README: hentikan backend, kosongkan skema, `pg_restore`). Karena migrasi U3 forward-only, skema kembali ke keadaan sebelum U3 setelah pemulihan.
- Peringatan rollback: pemulihan mengembalikan data ke saat sebelum migrasi U3, sehingga DDCL, versi, dan perubahan status yang dibuat setelah deploy ikut hilang. Dump pra-U3 hanya bertahan selama masih termasuk `BACKUP_KEEP` (bawaan 10) dump terbaru; bila ada banyak migrasi sesudahnya, salin dump itu ke luar volume atau naikkan `BACKUP_KEEP` sebelum migrasi berikutnya.

## Secrets management

U3 tidak menambah rahasia. Variabel lock bukan rahasia. Kredensial tetap hanya di `.env` lokal (gitignored) dan environment container; CI memakai nilai uji sekali pakai.

## Assumptions & Open Questions

None.
