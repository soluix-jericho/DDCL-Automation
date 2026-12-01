# NFR Requirements — u3-ddcl-composition — Performance

Sumber: `requirements.md` NFR1, `contract-summary.md` (target interaksi UI di bawah 2 detik), `functional-spec.md`, `rules.md` BR3.9, BR3.10, BR3.14, jawaban `nfr-requirements-questions.md` Q2, Q3. Penomoran U3 memakai sub-nomor mulai dari .30 pada tiap NFR supaya tidak bentrok dengan U1, U2, dan U4.

## Target

| ID | Target | Berlaku untuk | Kondisi |
|---|---|---|---|
| NFR1.30 | p95 < 2 detik (NFR1) | Baca satu DDCL lengkap (`GET /api/v1/ddcls/{id}`) dan simpan satu perubahan baris atau header (tambah, ubah, hapus, duplikasi, pindah baris, ambil dan perpanjang lock) | DDCL 200 baris checklist dan 200 baris rollback, sampai 2.000 DDCL termasuk versi, sampai 20 pengguna serentak |
| NFR1.31 | p95 < 3 detik | Buat versi baru (salin penuh, BR3.14) dan pasang bundle (BR3.6) | DDCL 200 baris checklist dan 200 baris rollback; satu transaksi database |
| NFR1.32 | p95 < 2 detik | Perubahan status (`submit`, `execute`, `rollback`) dan `PATCH /dates` | Kondisi sama seperti NFR1.30 |
| NFR1.33 | Tambahan p95 ≤ 50 ms per permintaan tulis | Pemeriksaan lock dan status di awal transaksi (BR3.10: `FOR UPDATE` pada satu baris `DdclDocument`) | Satu baris dikunci per permintaan; kunci dilepas saat transaksi selesai |
| NFR1.34 | Batas ukuran (lihat NFR2.40 dan NFR2.41) | Seluruh isian yang diterima rute U3 | Batas ukuran menjaga transaksi penyalinan revisi tetap kecil dan di bawah batas transaksi 10 detik |

## Verifikasi

Satu test beban di Build and Test, seperti U2 dan U4: seed 2.000 DDCL (sebagian besar kecil, beberapa 200 baris checklist dan 200 baris rollback), lalu 20 pengguna serentak menjalankan campuran baca, simpan satu baris, ambil dan perpanjang lock, buat versi, dan pasang bundle. p95 dihitung dari seluruh sampel dan dibandingkan dengan NFR1.30 sampai NFR1.33. Tidak ada indeks khusus selain `familyId` (dilayani constraint unik `(familyId, versionNumber)`, BR3.18) dan `parentDdclId`; test beban inilah yang membuktikan indeks itu cukup.

## Resource Constraints

- Tidak ada batas CPU atau memori eksplisit untuk v1 lokal. Ukuran satu transaksi dibatasi oleh batas jumlah baris dan ukuran nilai (NFR2.40, NFR2.41), bukan oleh konfigurasi server.

## Assumptions & Open Questions

None.
