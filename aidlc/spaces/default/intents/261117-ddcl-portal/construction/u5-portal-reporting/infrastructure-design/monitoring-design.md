# Infrastructure Design — u5-portal-reporting — Monitoring Design

## Sources

- [Q4] Pemantauan lewat log dengan resep `grep` di README dan skrip periksa harian yang dijalankan operator; tanpa alat atau peringatan otomatis.
- [memory] `nfr-design/observability-design.md` (NFR3.44–NFR3.47): baris log `ddcl.list` berdaftar putih dengan `durationMs`, `rows`, `total`, `status`, `hasSearch`, `hasStatus`, `hasDate`, `sortBy`, `page`; warn di atas 2 detik; error dengan `errorClass`; tanpa metrik atau tracing.
- [memory] U1 sampai U4 `monitoring-design.md`: `docker compose logs`, tanpa dashboard atau alerting.

## Metrics & KPIs

| Metric | Source | Threshold | Why it matters |
|---|---|---|---|
| Waktu daftar | `durationMs` pada baris `ddcl.list` | p95 < 1.000 ms (NFR1.40) | Memeriksa target kinerja rekap |
| Jumlah daftar lambat | Baris `ddcl.list` tingkat warn | 0 pada beban normal | Daftar lebih dari 2 detik menandakan data bertambah atau indeks belum cukup (NFR1.45) |
| Jumlah kegagalan daftar | Baris `ddcl.list` dengan `status` ≥ 500 atau `errorClass` (`report-timeout`, `db-unreachable`) | 0 pada beban normal | Batas waktu 5 detik atau database tidak terjangkau |
| Jumlah `write_busy` | Log, `"event":"write_busy"` (dari U2 dan U3) | 0 pada beban normal | Kolam koneksi yang dibagi dengan rute daftar |

## Alerts

| Alert | Condition | Severity | Routes to |
|---|---|---|---|
| Tidak ada alert otomatis di v1 | — | — | Operator menjalankan skrip periksa harian dan memeriksa log secara manual |

## SLIs / SLOs

| SLI | SLO target | Measurement window |
|---|---|---|
| Latensi daftar rekap | p95 < 1.000 ms (NFR1.40) | Diperiksa lewat test beban di Build and Test dan run mingguan (tanpa SLO formal berjalan) |
| Kegagalan daftar | 0 respons ≥ 500 pada beban normal | Sama |

## Logs & Tracing

- Log JSON ke stdout, ditangkap `docker compose logs backend`. Id permintaan Fastify menjadi id korelasi; tidak ada tracing terdistribusi. Nilai pencarian, judul, nama step, dan nama pembuat tidak pernah masuk log (NFR3.45); query disunting di log permintaan dan di penangan galat.
- Nilai literal field `event`: `ddcl.list` (info, warn bila lambat, error bila gagal); ini dasar resep di bawah dan test log.
- **Resep README** (tanpa alat tambahan):
  - Semua permintaan daftar: `docker compose logs backend | grep '"event":"ddcl.list"'`
  - Daftar lambat: `docker compose logs backend | grep '"event":"ddcl.list"' | grep '"level":40'`
  - Kegagalan daftar: `docker compose logs backend | grep '"event":"ddcl.list"' | grep '"level":50'`
  - Galat server umum: `docker compose logs backend | grep '"level":50'`
- **Skrip periksa harian (Q4 B):** `scripts/log-summary.sh` (shell, tanpa dependensi baru) dijalankan operator secara manual, tanpa penjadwal otomatis karena stack tidak punya penjadwal. Ia membaca `docker compose logs --since 24h backend` dan mencetak ringkasan jumlah: baris `ddcl.list` total, yang lambat (warn), yang gagal (error), `write_busy`, `lock_conflict`, dan seluruh baris tingkat error, serta p95 `durationMs` `ddcl.list`; mengembalikan kode keluar 1 bila ada kegagalan daftar atau `write_busy` agar bisa dipakai di skrip lain. Skrip hanya membaca log dan tidak mencetak nilai pencarian (yang memang tidak ada di log).
- Dashboard: tidak ada; layar Audit U4 tidak mencatat kejadian daftar.
- Retensi: rotasi `json-file` dari U4 (`max-size` 10 MB, `max-file` 5); jendela 24 jam bergantung pada log yang belum terputar.

## Assumptions & Open Questions

- [assumption] Operator menjalankan skrip secara manual setiap hari kerja; tidak ada penjadwal otomatis di v1. Bila ingin dijalankan terjadwal, itu menambah komponen yang belum diminta. Belum dikonfirmasi.
