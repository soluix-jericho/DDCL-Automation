# NFR Requirements — u5-portal-reporting — Observability

Sumber: `requirements.md` NFR2, `phases/construction.md` ## Error Handling, U3 `observability-requirements.md` (tidak ada isi DDCL di log), jawaban `nfr-requirements-questions.md` Q4.

| ID | Requirement | Verifikasi |
|---|---|---|
| NFR3.44 | Satu baris log JSON per permintaan daftar lewat pencatat Fastify yang sudah ada, memuat: durasi, jumlah baris dikembalikan, `total`, dan kode status | Test isi log satu permintaan berhasil |
| NFR3.45 | Filter dicatat hanya sebagai ada atau tidak (`hasSearch`, `hasStatus`, `hasDate`); nilai pencarian, judul, nama step, dan nama pembuat tidak pernah masuk log, juga pada galat dan permintaan yang ditolak (NFR2.66) | Test: kirim pencarian `RAHASIA123` lalu pastikan teks itu tidak muncul di seluruh keluaran log |
| NFR3.46 | Permintaan daftar yang lebih lambat dari 2 detik dicatat pada tingkat warn dengan durasinya; kegagalan database atau batas waktu dicatat pada tingkat error tanpa isi kueri | Test dengan kueri lambat dan database mati |
| NFR3.47 | Tidak ada metrik, tracing, atau peringatan baru di v1; log JSON adalah satu-satunya sinyal | Tidak ada komponen baru di Compose |

## Assumptions & Open Questions

None.
