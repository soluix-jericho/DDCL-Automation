# Infrastructure Design — u3-ddcl-composition — Monitoring Design

## Sources

- [Q4] Tanpa alat atau peringatan otomatis; resep `grep` di README untuk kejadian U3.
- [memory] `nfr-design/observability-design.md` (NFR3.40–NFR3.42): `DdclEventLog` berdaftar putih ke log JSON, durasi dari `responseTime` Fastify, tanpa metrik atau tracing, tanpa jenis kejadian audit baru.
- [memory] U1, U2, dan U4 `monitoring-design.md`: `docker compose logs`, tanpa dashboard atau alerting.

## Metrics & KPIs

| Metric | Source | Threshold | Why it matters |
|---|---|---|---|
| Waktu respons baca dan simpan DDCL | Log permintaan Fastify (`responseTime`) pada rute U3 | p95 < 2 detik (NFR1.30, NFR1.32) | Memeriksa target interaksi UI |
| Waktu respons buat versi dan pasang bundle | Log permintaan Fastify | p95 < 3 detik (NFR1.31) | Memeriksa biaya salin penuh |
| Jumlah `write_busy` | Log, `"event":"write_busy"` | 0 pada beban normal | Pembatas tulis penuh atau tunggu kunci baris lebih dari 3 detik menandakan beban abnormal |
| Jumlah `lock_conflict` | Log | Tidak ada ambang; lonjakan menandakan banyak pengguna berebut DDCL yang sama | Satu-satunya sinyal kontensi lock |
| Jumlah `newer_version_exists` dan `readonly_write_rejected` | Log | Tidak ada ambang | Menandakan layar basi atau klien yang keliru |

## Alerts

| Alert | Condition | Severity | Routes to |
|---|---|---|---|
| Tidak ada alert otomatis di v1 | — | — | Operator memeriksa log secara manual (resep di bawah) |

## SLIs / SLOs

| SLI | SLO target | Measurement window |
|---|---|---|
| Latensi baca dan simpan DDCL | p95 < 2 detik (NFR1.30, NFR1.32) | Diperiksa lewat test beban di Build and Test (tanpa SLO formal berjalan) |
| Latensi buat versi dan pasang bundle | p95 < 3 detik (NFR1.31) | Sama |
| Kasus terburuk (200 + 200 baris × ~50 KB) | Selesai di bawah batas transaksi 10 detik tanpa galat (NFR1.34) | Sama; waktunya dicatat |

## Logs & Tracing

- Log JSON ke stdout, ditangkap `docker compose logs backend`. Id permintaan Fastify menjadi id korelasi; tidak ada tracing terdistribusi. Isi DDCL tidak pernah masuk log (NFR2.43).
- Nilai literal field `event`: `status_changed`, `version_created`, `ddcl_deleted`, `lock_acquired`, `lock_released`, `dates_changed`, `lock_conflict`, `newer_version_exists`, `readonly_write_rejected`, `write_busy`; ini dasar resep di bawah dan test log.
- **Resep README** (tanpa alat tambahan):
  - Tulis sibuk: `docker compose logs backend | grep '"event":"write_busy"'`
  - Kontensi lock: `docker compose logs backend | grep '"event":"lock_conflict"'`
  - Perubahan status: `docker compose logs backend | grep '"event":"status_changed"'`
  - Penghapusan DDCL: `docker compose logs backend | grep '"event":"ddcl_deleted"'`
  - Galat server: `docker compose logs backend | grep '"level":50'`
- Dashboard: tidak ada; layar Audit U4 tidak mencatat kejadian U3 (NFR3.42).
- Retensi: rotasi `json-file` dari U4 (`max-size` 10 MB, `max-file` 5).

## Assumptions & Open Questions

None.
