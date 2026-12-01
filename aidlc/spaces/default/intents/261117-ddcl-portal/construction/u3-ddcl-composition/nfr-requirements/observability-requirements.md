# NFR Requirements — u3-ddcl-composition — Observability

Sumber: U1, U2, dan U4 `observability-requirements.md` (log JSON ke stdout, jenis kejadian audit U4), `rules.md` BR3.8, BR3.9, BR3.14, BR3.16, jawaban `nfr-requirements-questions.md` Q5.

## Log

| ID | Requirement |
|---|---|
| NFR3.40 | Backend mencatat log JSON ke stdout untuk setiap: perubahan status (`submit`, `execute`, `rollback`), pembuatan versi, penghapusan DDCL, pengambilan lock, perpanjangan lock yang mengubah pemegang, dan pelepasan lock (eksplisit atau otomatis saat submit). Isi minimal: jenis kejadian, id DDCL, id pengguna, status lama dan status baru (bila relevan), dan waktu. Log tidak pernah memuat isi header, nilai isian, `parameterValues`, teks rollback, atau rahasia (NFR2.43). |
| NFR3.41 | Penolakan penting dicatat di level peringatan tanpa isi DDCL: 409 lock milik orang lain, 409 `newer_version_exists`, 403 tulis ke DDCL read-only. Kesalahan 500 dicatat di level error bersama id permintaan. |

## Catatan Audit U4

| ID | Requirement |
|---|---|
| NFR3.42 | Daftar jenis kejadian `AuditEvent` U4 adalah enum tertutup (`login_success` sampai `lockout_cleared_by_admin`, `entities.md` U4). Unit ini tidak menambah jenis kejadian ke tabel audit dan tidak mengubah enum itu; kejadian U3 pada NFR3.40 cukup dicatat di log JSON. Menambah jenis kejadian DDCL ke tabel audit adalah perubahan skema U4 yang dapat diputuskan terpisah. |

## Metrik dan Peringatan

- Tidak ada sistem metrik atau pemantauan terpisah di v1 lokal. Kesehatan tetap lewat `GET /health` yang sudah ada; laju kesalahan dibaca dari log (jumlah baris level error).
- Pelacakan terdistribusi tidak diperlukan (satu proses backend).

## Assumptions & Open Questions

None.
