# NFR Design — u3-ddcl-composition — Observability

Sumber: `nfr-requirements/observability-requirements.md` (NFR3.40–NFR3.42), U4 `nfr-design/observability-design.md` (LogRedactor), `rules.md` BR3.7–BR3.9, BR3.14, BR3.16, jawaban `nfr-design-questions.md` Q5.

## Log Kejadian (Q5)

Satu pembantu backend `DdclEventLog` menulis log JSON seragam lewat pencatat Fastify yang sudah ada. Bentuk: `{ event, ddclId, userId, fromStatus?, toStatus?, fields? }`, hanya field daftar putih (NFR2.43); tidak pernah memuat isi header, nilai isian, atau teks rollback.

| `event` | Dicatat saat | Level |
|---|---|---|
| `status_changed` | `submit`, `execute`, `rollback` berhasil (status lama dan baru) | info |
| `version_created` | `POST /versions` berhasil (id asal dan id baru) | info |
| `ddcl_deleted` | `DELETE /ddcls/{id}` berhasil | info |
| `lock_acquired`, `lock_released` | lock diambil, berpindah pemegang, dilepas (eksplisit atau saat submit) | info |
| `dates_changed` | `PATCH /dates` berhasil: hanya nama field yang berubah (`sentAt`, `executedAt`, `rolledBackAt`), tanpa nilai | info |
| `lock_conflict`, `newer_version_exists`, `readonly_write_rejected` | 409 lock milik orang lain, 409 versi lebih baru, 403 tulis ke DDCL read-only | warn |
| `write_busy` | 503 dari pembatas tulis atau `lock_timeout` | warn |

Kesalahan 500 dicatat di level error bersama id permintaan, tanpa isi DDCL. Kejadian ditulis setelah transaksi berhasil (bukan di dalamnya) sehingga kegagalan transaksi tidak meninggalkan log yang menyatakan sebaliknya.

## Durasi dan Kesehatan

- Durasi permintaan dibaca dari log permintaan Fastify yang sudah ada (`responseTime` dengan id permintaan); p95 diverifikasi lewat test beban (`performance-design.md`) dan dapat dihitung dari log.
- Kesehatan tetap lewat `GET /health` yang sudah ada; laju kesalahan dibaca dari jumlah baris level error. Tidak ada sistem metrik, pelacakan terdistribusi, atau dasbor di v1 lokal.

## Tabel Audit U4

Unit ini tidak menambah jenis kejadian ke `AuditEvent` U4: enum jenis kejadian-nya tertutup (NFR3.42). Kejadian di atas cukup di log JSON; menambah jenis ke tabel audit adalah perubahan skema U4 yang diputuskan terpisah.

## Assumptions & Open Questions

None.
