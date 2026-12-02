# Infrastructure Design — u5-portal-reporting — Infrastructure Specification

## Sources

- [Q1] Tiga variabel laporan di Compose dan `.env.example`, divalidasi saat start.
- [Q2] Migrasi dua indeks memakai `start-prod.sh` yang ada; tidak ada langkah baru.
- [memory] `nfr-design/logical-components.md`, `reliability-design.md`, `performance-design.md`: tidak ada layanan, port, atau container baru; transaksi baca `REPEATABLE READ`, `ReportEventLog`, dan `ReportErrorMapping` berjalan di proses backend.
- [memory] `components.md` (Domain Design, komponen DdclDocument): rekap tetap modul di backend modular monolith yang sama.
- [memory] `functional-spec.md` (Functional Design U5): satu rute baca dan satu layar; semua alur memakai API backend dan database yang sama.
- [memory] U1 sampai U4 `infrastructure-design/infrastructure-specification.md`: tiga container (`backend`, `frontend`, `db`), `start-prod.sh`, volume `ddcl_backups`, `db` tanpa published port, `docker-compose.yml` yang sudah meneruskan `LOCK_TTL_MINUTES` dan `LOCK_RENEW_MINUTES`.

## Deployment

| Facet | Choice | Rationale |
|---|---|---|
| Compute model | Tetap tiga container U1; tidak ada container, proses, atau penjadwal baru | NFR1.44 |
| Networking topology | Tidak berubah: satu jaringan Compose, `db` tanpa published port | NFR2.60 |
| Storage strategy | Tidak ada volume baru dan tidak ada tabel atau kolom baru; hanya dua indeks pada tabel DDCL (`createdAt`, `status`) di database yang sama | NFR4.42, NFR4.40 |
| Environments | Satu lingkungan lokal, tidak berubah (`team.md` ## Deployment) | NFR3.43 |
| IaC approach | `docker-compose.yml`, `Dockerfile`, `backend/scripts/start-prod.sh` (tidak berubah), `.env.example`; tidak ada IaC baru | Cukup untuk lokal |
| Konfigurasi laporan (Q1) | `REPORT_TIMEZONE` (bawaan `Asia/Jakarta`), `REPORT_STATEMENT_TIMEOUT_MS` (bawaan 5000), `REPORT_TX_TIMEOUT_MS` (bawaan 6000) diteruskan di `environment` service `backend` dengan nilai bawaan dan ditulis di `.env.example`. `loadReportConfig()` memvalidasi saat start: zona IANA yang sah, dua batas waktu bilangan bulat positif, batas transaksi lebih besar dari batas pernyataan; selain itu backend gagal start dengan pesan yang menyebut kuncinya. Frontend tidak mendapat variabel baru | NFR3.43, NFR3.42 |
| Resource sizing | Tanpa limit eksplisit. Rute daftar tidak memakai pembatas tulis dan hanya mengambil satu koneksi dari kolam per permintaan (`connection_limit=14` dari U3 cukup: pembatas tulis Library 4 + U3 4 menyisakan 6 untuk baca termasuk daftar). Kolam habis atau batas waktu dijawab 503 oleh pemetaan galat laporan | NFR1.40, NFR3.42 |
| Urutan start dan migrasi (Q2) | `start-prod.sh` tidak berubah: cadangan bersyarat bila ada migrasi tertunda pada database berisi, lalu `prisma migrate deploy`, lalu server. Migrasi U5 hanya `CREATE INDEX` biasa (tabel kecil, tanpa `CONCURRENTLY`) dan tidak mengubah baris | NFR4.42 |
| Zona waktu database | Konversi `AT TIME ZONE` memakai basis data zona waktu IANA di gambar PostgreSQL resmi yang sudah dipakai Compose; nama zona dari konfigurasi dikirim sebagai parameter | NFR4.41 |
| Healthcheck | Tetap `GET /health` dan `start_period` 300 detik dari U2 | NFR3.43 |
| Rotasi log | Tidak berubah (`json-file`, `max-size` 10m, `max-file` 5 dari U4) | NFR3.44 |
| Header respons | `Cache-Control: no-store` diatur di kode rute; tanpa reverse proxy sehingga tidak ada pengaturan cache di lapisan lain | NFR2.64 |

## Infrastructure Services

| Service | Role | Configuration | Notes |
|---|---|---|---|
| PostgreSQL (`db`) | database | Tidak berubah; objek tambahan: dua indeks pada tabel DDCL | `statement_timeout` diatur per transaksi (`SET LOCAL`), bukan di konfigurasi server |
| Backend (`backend`) | application server | Environment baru `REPORT_TIMEZONE`, `REPORT_STATEMENT_TIMEOUT_MS`, `REPORT_TX_TIMEOUT_MS`; satu rute baca baru; log `ddcl.list` | Healthcheck dipertahankan |
| Frontend (`frontend`) | web UI | Layar Dashboard dan navigasi kiri; tanpa variabel `VITE_*` baru dan tanpa dependensi baru | Navigasi kiri mengubah shell yang dipakai semua layar |
| Cache / queue / search / CDN / DNS / load balancer | — | Tidak ada | Skala v1 (NFR1.44) |

## Shared Infrastructure

| Shared Resource | Owner Unit | Consumer Units | Access Boundary |
|---|---|---|---|
| PostgreSQL (satu database) | u1-walking-skeleton | u2, u3, u4, u5, u6 | Hanya backend yang terhubung; migrasi Prisma berurutan antar Unit |
| Volume `ddcl_backups` dan `start-prod.sh` | u2-step-library | u3 sampai u6 | Hanya `backend` yang menulis; migrasi U5 ikut tercadangkan |
| Kolam koneksi database (`connection_limit=14`) | u1-walking-skeleton (dinaikkan u3) | Semua rute backend | Rute daftar mengambil satu koneksi per permintaan |
| SessionGate dan RoleRegistry | u4-user-accounts | Rute daftar U5 | U5 hanya mendeklarasikan role minimal rutenya (viewer) |
| Shell frontend | u1-walking-skeleton | Semua layar | U5 mengganti deretan tab atas dengan navigasi kiri; id uji menu dipertahankan |

## Traceability Notes

- NFR1.40–NFR1.45: perilaku kueri dan layar di kode; tambahan infrastruktur hanya pembuktian lewat test beban dan dua indeks.
- NFR2.60–NFR2.66: skema, serializer, dan RoleRegistry di kode; tidak ada resource infrastruktur baru.
- NFR3.40–NFR3.43, NFR4.40–NFR4.42: transaksi baca dan migrasi indeks di database yang ada; konfigurasi laporan di environment.

## Assumptions & Open Questions

None.
