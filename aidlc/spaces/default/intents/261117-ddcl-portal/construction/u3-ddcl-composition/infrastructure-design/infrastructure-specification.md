# Infrastructure Design — u3-ddcl-composition — Infrastructure Specification

## Sources

- [Q1] Dua variabel lock di Compose dan `.env.example`; backend mengirim `renewEveryMs` ke frontend.
- [Q2] Migrasi U3 memakai `start-prod.sh` yang ada; tidak ada langkah baru.
- [memory] `nfr-design/logical-components.md`, `reliability-design.md`, `performance-design.md`: tidak ada layanan, port, atau container baru; instans pembatas tulis kedua, `ddclTx`, dan `DdclEventLog` berjalan di proses backend.
- [memory] `components.md` (Domain Design, komponen DdclDocument): tetap satu modul di backend modular monolith yang sama.
- [memory] `functional-spec.md` (Functional Design U3): semua alur memakai API backend dan database yang sama.
- [memory] U1, U2, dan U4 `infrastructure-design/infrastructure-specification.md`: tiga container (`backend`, `frontend`, `db`), `start-prod.sh`, volume `ddcl_backups`, `db` tanpa published port.

## Deployment

| Facet | Choice | Rationale |
|---|---|---|
| Compute model | Tetap tiga container U1; tidak ada container, proses, atau penjadwal baru. Lock kedaluwarsa tidak memerlukan tugas latar belakang (dianggap lepas saat dibaca) | NFR3.35, NFR3.33 |
| Networking topology | Tidak berubah: satu jaringan Compose, `db` tanpa published port | NFR2.44 |
| Storage strategy | Tidak ada volume baru. `ddcl_pgdata` dan `ddcl_backups` tetap; kolom baru di `DdclDocument` (`familyId`, `versionNumber`, `parentDdclId`, `sentAt`, `executedAt`, `rolledBackAt`, `rollbackNote`, `lockedByUserId`, `lockedAt`) dan tabel `ChecklistItem` dan `RollbackItem` ada di database yang sama | NFR4.30, NFR4.32 |
| Environments | Satu lingkungan lokal, tidak berubah (`team.md` ## Deployment) | NFR3.35 |
| IaC approach | `docker-compose.yml`, `Dockerfile`, `backend/scripts/start-prod.sh` (tidak berubah), `.env.example`; tidak ada IaC baru | Cukup untuk lokal |
| Resource sizing | Tanpa limit eksplisit. Pembatas tulis U3 membatasi 4 tulis serentak per proses; dua pembatas tulis (Library 4 + U3 4) di atas `connection_limit=10` hanya menyisakan 2 koneksi untuk baca dan pemeriksaan sesi, jadi `connection_limit` dinaikkan ke 14 di `DATABASE_URL` pada `.env.example` (nilai `.env` lokal yang sudah ada tidak berubah sendiri dan harus disesuaikan manual). Kolam yang habis dijawab 503 oleh error handler yang ada (`P2024`, `pool_timeout` 10 detik), bukan 500 | NFR1.33, NFR2.45 |
| Konfigurasi lock (Q1) | `LOCK_TTL_MINUTES` (bawaan 15) dan `LOCK_RENEW_MINUTES` (bawaan 5) diteruskan di `environment` service `backend` dengan nilai bawaan dan ditulis di `.env.example`. `loadLockConfig()` memvalidasi saat start: keduanya bilangan bulat positif dan interval kurang dari separuh batas; selain itu backend gagal start dengan pesan yang menyebut variabelnya. Backend mengembalikan `renewEveryMs` di info lock respons DDCL sehingga frontend memakai nilai dari backend dan tidak punya variabel `VITE_*` sendiri | NFR3.34 |
| Urutan start dan migrasi (Q2) | `start-prod.sh` tidak berubah: cadangan bersyarat bila ada migrasi tertunda pada database berisi, lalu `prisma migrate deploy` (satu transaksi, BR3.18), lalu server. Baris `DdclDocument` lama diisi `familyId = id`, `versionNumber = 1` oleh migrasi itu sendiri; tidak ada langkah pengisian di server | NFR4.31 |
| Healthcheck | Tetap `GET /health` dan `start_period` 300 detik dari U2 | NFR3.35 |
| Rotasi log | Tidak berubah (`json-file`, `max-size` 10m, `max-file` 5 dari U4) | NFR3.40 |
| Batas badan permintaan | Rute U3 memakai batas badan 256 KB di kode Fastify; tanpa reverse proxy sehingga tidak ada batas di lapisan lain | NFR1.34, NFR2.41 |

## Infrastructure Services

| Service | Role | Configuration | Notes |
|---|---|---|---|
| PostgreSQL (`db`) | database | Tidak berubah; objek tambahan: kolom baru `DdclDocument`, nilai status `Tereksekusi` dan `DiRollback`, constraint unik `(familyId, versionNumber)`, indeks `parentDdclId`, constraint urutan tanggal status | `lock_timeout` diatur per transaksi (`SET LOCAL`, 3 detik), bukan di konfigurasi server |
| Backend (`backend`) | application server | Environment baru `LOCK_TTL_MINUTES`, `LOCK_RENEW_MINUTES`; instans pembatas tulis U3 (4 serentak) di dalam proses | Healthcheck dipertahankan |
| Frontend (`frontend`) | web UI | Tidak berubah selain layar edit DDCL (perpanjangan lock, spanduk lock habis, mode baca); tanpa variabel `VITE_*` baru | Tanpa dependensi baru |
| Cache / queue / search / CDN / DNS / load balancer | — | Tidak ada | Skala v1 (NFR1.35) |

## Shared Infrastructure

| Shared Resource | Owner Unit | Consumer Units | Access Boundary |
|---|---|---|---|
| PostgreSQL (satu database) | u1-walking-skeleton | u2, u3, u4, u5, u6 | Hanya backend yang terhubung; migrasi Prisma berurutan antar Unit |
| Volume `ddcl_backups` dan `start-prod.sh` | u2-step-library | u3 sampai u6 | Hanya `backend` yang menulis; migrasi U3 ikut tercadangkan |
| Kolam koneksi database (`connection_limit=10`) | u1-walking-skeleton | Semua rute backend | Dibatasi pembatas tulis Library (4) dan U3 (4) |
| SessionGate dan RoleRegistry | u4-user-accounts | Semua rute U3 | U3 hanya mendeklarasikan role minimal rutenya |

## Traceability Notes

- NFR1.30–NFR1.35: perilaku aplikasi dan pembatas di kode; satu-satunya tambahan infrastruktur adalah pembuktian lewat test beban.
- NFR2.40–NFR2.51: skema, pembatas, dan RoleRegistry di kode; tidak ada resource infrastruktur baru.
- NFR3.30–NFR3.35, NFR4.30–NFR4.32: transaksi dan migrasi di database yang ada; konfigurasi lock di environment.

## Assumptions & Open Questions

None.
