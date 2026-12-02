# NFR Requirements — u5-portal-reporting — Scalability

Sumber: `requirements.md` NFR1 (di bawah 20 pengguna aktif, ratusan DDCL per tahun), NFR4 (tanpa penghapusan otomatis), U5 `rules.md` BR5.7, BR5.16, jawaban `nfr-requirements-questions.md` Q1, Q2, Q3.

| ID | Requirement | Kondisi |
|---|---|---|
| NFR1.44 | Rekap memenuhi NFR1.40 dan NFR1.41 sampai 2.000 DDCL termasuk versi (≈1.500 keluarga) dan 20 pengguna serentak; satu instance backend, tanpa cache dan tanpa penjadwalan latar belakang | Skala v1; data tumbuh ratusan DDCL per tahun sehingga batas ini cukup untuk beberapa tahun |
| NFR4.40 | Ukuran respons satu permintaan tidak bertambah dengan jumlah DDCL: paling banyak 25 baris dan, per baris, paling banyak tiga nama step dan daftar versi satu keluarga (batas jumlah versi mengikuti penggunaan nyata; tidak ada batas khusus di v1) | Paging di server (BR5.7); data tidak dibuang otomatis (NFR4) |
| NFR1.45 | Bila jumlah DDCL melampaui 2.000 secara berarti, langkah berikutnya adalah mengukur ulang dengan test beban yang sama lalu menimbang indeks pencarian teks (mis. indeks trigram) atau kolom turunan; tidak dibangun di v1 | Pemicu peninjauan ulang, bukan kebutuhan v1 |

## Assumptions & Open Questions

None.
