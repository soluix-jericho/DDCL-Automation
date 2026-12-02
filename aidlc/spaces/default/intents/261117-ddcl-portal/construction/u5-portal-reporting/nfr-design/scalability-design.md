# NFR Design — u5-portal-reporting — Scalability

Sumber: `scalability-requirements.md` NFR1.44, NFR1.45, NFR4.40, `performance-design.md`, U5 `rules.md` BR5.7, BR5.16, `nfr-requirements-questions.md` Q1, `nfr-design-questions.md` Q3 (A: indeks tambahan hanya bila test beban membuktikan perlu).

## Arsitektur

- Satu instance backend dan satu PostgreSQL (Compose lokal). Rute daftar tanpa status di proses (tidak ada cache, sesi, atau penghitung di memori): bila di masa depan ada beberapa instance, rute ini tidak berubah.
- Beban dibatasi oleh paging di server (25 baris per halaman, BR5.7), sehingga ukuran respons dan jumlah pembacaan tetap berapa pun jumlah DDCL (NFR4.40, NFR1.42).
- Daftar versi per baris hanya memuat id, nomor, judul, dan status; keluarga dengan banyak versi menambah byte, bukan jumlah pembacaan. Tidak ada batas jumlah versi di v1 (NFR4.40).

## Ambang dan peninjauan ulang

| Ukuran | Tindakan |
|---|---|
| Sampai 2.000 DDCL termasuk versi (≈1.500 keluarga), 20 pengguna serentak | Desain ini cukup (NFR1.44), dibuktikan test beban NFR1.40 |
| p95 daftar lebih dari 1 detik pada test beban atau pemakaian nyata | Periksa rencana kueri; tambah indeks yang terbukti dipakai (sentAt, atau indeks ekspresi judul) |
| Lebih dari ±2.000 DDCL secara berarti | Ukur ulang dengan test beban yang sama; pertimbangkan indeks trigram untuk pencarian judul atau kolom turunan versi terbaru (NFR1.45) |
| Beberapa instance backend | Tidak ada perubahan pada rute daftar; kolam koneksi dikaji di Infrastructure Design |

Tidak ada partisi data, antrean, atau skala otomatis di v1.

## Assumptions & Open Questions

None.
