# NFR Requirements — u3-ddcl-composition — Reliability

Sumber: `requirements.md` NFR3 dan NFR4, `rules.md` BR3.3, BR3.8, BR3.9, BR3.10, BR3.14, BR3.16, BR3.18, `aidlc/spaces/default/memory/phases/construction.md` ## Error Handling, jawaban `nfr-requirements-questions.md` Q4, Q5.

## Konsistensi dan Kegagalan

| ID | Requirement |
|---|---|
| NFR3.30 | Setiap perubahan U3 yang menyentuh lebih dari satu baris (tambah step beserta pasangan rollback, duplikasi, pasang bundle, pindah dan hapus baris beserta perapatan posisi, buat versi, hapus DDCL, perubahan status beserta pelepasan lock) dijalankan dalam satu transaksi database: semua berhasil atau tidak ada yang tersimpan. Tidak ada DDCL, baris, atau posisi yang tersimpan sebagian. |
| NFR3.31 | Perubahan status memakai UPDATE bersyarat pada status yang diharapkan (BR3.8) dan pengambilan lock memakai UPDATE bersyarat atomik (BR3.9). Dua permintaan serentak menghasilkan tepat satu keberhasilan dan satu 409; pelanggaran unik `(familyId, versionNumber)` dijawab 409 `newer_version_exists` (BR3.14). |
| NFR3.32 | Kesalahan database atau kesalahan tak terduga dijawab 500 generik tanpa detail internal (BR1.5 U1) dan dicatat di log tanpa isi DDCL (NFR2.43). Kesalahan yang dapat dipulihkan (409 `lock_required`, 409 lock milik orang lain) dijawab dengan kode yang membedakan, sehingga layar mengambil lock lagi dan mengulang tanpa menghilangkan isian pengguna (BR3.10). Tidak ada retry otomatis di backend atau klien selain `GET` (`contract-summary.md`). |
| NFR3.33 | Lock yang habis tidak bisa meloloskan tulisan: pemeriksaan dilakukan di dalam transaksi perubahan itu sendiri (BR3.10). Lock tanpa aktivitas lepas sendiri setelah batas waktu tanpa tugas latar belakang (BR3.9). |

## Konfigurasi Lock

| ID | Requirement |
|---|---|
| NFR3.34 | Batas lock (bawaan 15 menit) dan interval perpanjangan layar edit (bawaan 5 menit) dibaca dari konfigurasi lingkungan dan divalidasi saat backend start: keduanya bilangan bulat positif dan interval harus kurang dari separuh batas. Nilai tidak sah membuat backend gagal start dengan pesan yang menyebut variabelnya (tidak ada nilai bawaan diam-diam yang menutupi kekeliruan). Jam yang dipakai selalu jam database (BR3.9). |

## Data dan Migrasi

| ID | Requirement |
|---|---|
| NFR4.31 | Migrasi U3 berjalan dalam satu transaksi, mengisi data DdclDocument lama tanpa kehilangan data (BR3.18), dan didahului prosedur cadangan sebelum migrasi dari U2. Bila ada baris yang tak bisa dipenuhi, migrasi gagal seluruhnya. |
| NFR4.32 | Data DDCL disimpan permanen (NFR4): satu-satunya penghapusan adalah penghapusan Draft oleh admin dengan konfirmasi (BR3.16); revisi tidak pernah mengubah versi asal (BR3.14). |
| NFR3.35 | Ketersediaan: v1 berjalan lokal via Docker Compose (NFR3); tidak ada target ketersediaan (SLA) di luar itu, dan tidak ada pemulihan bencana di luar cadangan pra-migrasi dan cadangan database yang dijalankan operator. |

## Assumptions & Open Questions

None.
