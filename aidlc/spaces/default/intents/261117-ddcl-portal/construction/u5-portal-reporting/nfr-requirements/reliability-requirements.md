# NFR Requirements — u5-portal-reporting — Reliability

Sumber: `requirements.md` NFR3, NFR4, `phases/construction.md` ## Error Handling, U5 `rules.md` BR5.5, BR5.9, BR5.12, jawaban `nfr-requirements-questions.md` Q2, Q5.

| ID | Requirement | Verifikasi |
|---|---|---|
| NFR3.40 | Rute daftar hanya membaca: tidak menulis ke tabel apa pun, tidak mengambil atau memperpanjang lock, dan tidak mengubah `stepSnapshot` (BR5.9) | Test bahwa jumlah baris dan isi semua tabel sama sebelum dan sesudah permintaan daftar |
| NFR3.41 | Satu permintaan daftar membaca dari satu pandangan data yang konsisten (satu transaksi baca), sehingga `total`, `items`, dan `versions` berasal dari keadaan yang sama saat DDCL disimpan serentak | Test dengan penyimpanan dan pembuatan versi serentak: jumlah dan isi baris tidak saling bertentangan |
| NFR3.42 | Database tidak tersedia atau kueri melewati batas waktu 5 detik: jawab 503 dengan pesan generik (tanpa isi kueri atau data) dan layar menampilkan "Gagal memuat rekap" dengan tombol Coba lagi; tidak ada daftar sebagian yang tampil sebagai lengkap (BR5.12) | Test dengan database dimatikan dan kueri yang dibuat lambat |
| NFR3.43 | `REPORT_TIMEZONE` berisi nama zona IANA yang sah, bawaan `Asia/Jakarta`; nilai tidak sah menggagalkan start backend dengan pesan yang menyebut kuncinya dan bentuk yang diharapkan; kunci ditambahkan ke contoh env dan Compose (BR5.5) | Test start dengan nilai kosong, sah, dan tidak sah |
| NFR4.41 | Batas hari filter tanggal konsisten dengan zona `REPORT_TIMEZONE`: tanggal yang jatuh tepat pada tengah malam zona itu (akhir hari `dateTo`, awal hari `dateFrom`) dan hari pergantian bulan dan tahun dihitung benar | Test batas tengah malam, akhir bulan, akhir tahun, dan tahun kabisat |
| NFR4.42 | Migrasi U5 hanya menambah indeks pada `createdAt` dan `status`; tidak mengubah atau menghapus data, mengikuti prosedur cadangan sebelum migrasi dari U2, dan dapat dibatalkan dengan menghapus indeks tanpa kehilangan data | Test migrasi pada salinan data U3 dan U4 |

## Assumptions & Open Questions

- [assumption] Batas waktu kueri 5 detik (NFR3.42) diturunkan dari kebiasaan U2 sampai U4 untuk "setiap panggilan punya batas waktu" (corner checklist) dan batas transaksi 10 detik U3; angka pastinya tidak ditanyakan. Perlu dikonfirmasi saat persetujuan.
