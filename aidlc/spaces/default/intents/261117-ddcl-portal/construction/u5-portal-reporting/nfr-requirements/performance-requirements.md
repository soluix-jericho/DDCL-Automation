# NFR Requirements — u5-portal-reporting — Performance

Sumber: `requirements.md` NFR1, `contract-summary.md` (target interaksi UI di bawah 2 detik), U5 `functional-spec.md`, `rules.md` BR5.7, BR5.12, BR5.16, jawaban `nfr-requirements-questions.md` Q1, Q2. Penomoran U5 memakai sub-nomor mulai dari .40 pada tiap NFR supaya tidak bentrok dengan U1 sampai U4.

## Target

| ID | Target | Berlaku untuk | Kondisi |
|---|---|---|---|
| NFR1.40 | p95 < 1 detik | Satu `GET /api/v1/ddcls` (25 baris) dengan kombinasi filter, cari, dan urutan apa pun | Sampai 2.000 DDCL termasuk versi (≈1.500 keluarga), 20 pengguna serentak, data seed U3 |
| NFR1.41 | p95 < 2 detik (NFR1) | Interaksi layar rekap dari tindakan pengguna sampai daftar tampil (buka Dashboard, ganti filter, ganti halaman, ganti urutan) | Jaringan lokal normal, kondisi NFR1.40 |
| NFR1.42 | Jumlah pembacaan database per permintaan daftar tetap (tidak lebih dari 5, berapa pun jumlah baris di halaman) | Pengambilan baris keluarga, nama pembuat, jumlah dan tiga nama step, dan `versions` untuk satu halaman | BR5.16: tidak ada pembacaan per baris |
| NFR1.43 | Pencarian dikirim paling cepat 300 ms setelah ketikan terakhir; hanya hasil permintaan terbaru dipakai | Kolom Cari judul | BR5.12: mengurangi beban dan mencegah hasil lama menimpa yang baru |

## Verifikasi

Satu test beban di Build and Test, memakai data seed U3 (2.000 DDCL) dan 20 pengguna serentak yang menjalankan campuran daftar tanpa filter, cari judul, filter status, filter tanggal, urutan semua kolom, dan halaman ke-2 sampai ke-60. p95 dihitung dari seluruh sampel dan dibandingkan dengan NFR1.40. Jumlah pembacaan database dihitung dalam test integrasi untuk halaman berisi 1 dan 25 baris dan harus sama (NFR1.42). Indeks pada `createdAt` dan `status` (Q2 B) ditambahkan lewat migrasi U5; test beban membuktikan target tercapai bersama indeks itu.

## Resource Constraints

- Tidak ada cache hasil daftar di v1 dan tidak ada batas CPU atau memori eksplisit. Cari judul memindai tabel (pencocokan sebagian kata tidak bisa memakai indeks biasa), memadai untuk ribuan baris.

## Assumptions & Open Questions

None.
