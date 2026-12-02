# NFR Design — u5-portal-reporting — Observability

Sumber: `observability-requirements.md` NFR3.44–NFR3.47, `security-requirements.md` NFR2.66, `nfr-requirements-questions.md` Q4, `nfr-design-questions.md` Q2 (A: kegagalan batas waktu dicatat sebagai `report-timeout`), U3 `observability-design.md` (`DdclEventLog`, daftar putih).

## Log (NFR3.44, NFR3.45, NFR3.46)

Satu baris log JSON per permintaan daftar, ditulis oleh penangan rute setelah transaksi selesai lewat pencatat Fastify yang sudah ada (tanpa logger baru). Seperti `DdclEventLog` U3, baris dibentuk dari daftar putih field, bukan dari objek permintaan:

| Field | Isi | Tingkat |
|---|---|---|
| `event` | `ddcl.list` | info |
| `durationMs` | Lama seluruh transaksi baca | info |
| `rows` | Jumlah baris dikembalikan | info |
| `total` | Jumlah keluarga yang cocok | info |
| `status` | Kode status HTTP | info |
| `hasSearch`, `hasStatus`, `hasDate` | Boolean: apakah filter itu terisi | info |
| `sortBy`, `page` | Nilai enum dan nomor halaman (bukan teks bebas) | info |

Aturan tingkat:

- `durationMs` lebih dari 2.000: tingkat warn dengan field yang sama (NFR3.46).
- Kegagalan atau batas waktu database: tingkat error dengan `errorClass` (mis. `report-timeout`, `db-unreachable`) dan tanpa isi kueri, parameter, atau pesan galat mentah (NFR3.46, NFR2.66).
- Permintaan yang ditolak 400, 401, atau 403 dicatat oleh log permintaan yang sudah ada tanpa parameter query; `search`, judul, nama step, dan nama pembuat tidak pernah ditulis, juga bukan sebagai bagian URL: pencatat permintaan Fastify dikonfigurasi menyunting query string pada serializer `req` untuk rute ini (NFR3.45).

## Yang tidak dibangun (NFR3.47)

Tidak ada metrik, tracing, penghitung, dasbor operasional, atau peringatan baru; log JSON di stdout adalah satu-satunya sinyal, dibaca lewat `docker compose logs`.

## SLI yang bisa dibaca dari log

| SLI | Cara membaca |
|---|---|
| Latensi daftar | `durationMs` pada `ddcl.list` (target NFR1.40: p95 < 1.000 ms) |
| Kegagalan daftar | Baris `ddcl.list` dengan `status` ≥ 500 |
| Daftar lambat | Baris tingkat warn `ddcl.list` |

Tidak ada SLO formal di v1 selain target NFR1.40.

## Assumptions & Open Questions

None.
