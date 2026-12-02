# NFR Design — u5-portal-reporting — Performance

Sumber: `performance-requirements.md` NFR1.40–NFR1.43, `scalability-requirements.md` NFR1.44, NFR1.45, `tech-stack-decisions.md`, U5 `rules.md` BR5.1–BR5.8, BR5.16, U5 `functional-spec.md` (alur W1–W3 dan layar Dashboard), `nfr-requirements-questions.md` Q2 (B), `nfr-design-questions.md` Q3 (A: `sentAt` tidak diindeks).

## Bentuk kueri daftar (NFR1.40, NFR1.42)

Satu permintaan daftar memakai paling banyak lima pembacaan database dalam satu transaksi baca (lihat reliability-design.md):

| # | Pembacaan | Isi |
|---|---|---|
| 1 | Keluarga yang lolos | Pilih versi terbaru tiap `familyId` (versionNumber tertinggi, dilayani indeks unik `(familyId, versionNumber)` U3), terapkan filter judul, status, dan tanggal pada baris versi terbaru itu, hitung `total`, urutkan dengan pemecah seri tetap (BR5.6), ambil 25 baris untuk halaman. `total` dan 25 baris keluar dari satu pernyataan (jumlah total lewat fungsi jendela) sehingga tidak ada hitungan terpisah |
| 2 | Nama pembuat | Ambil `name` untuk himpunan `createdByUserId` halaman itu dengan satu kueri `IN` |
| 3 | Jumlah step | Hitung `ChecklistItem` per `ddclId` untuk id versi terbaru halaman itu dengan satu kueri pengelompokan |
| 4 | Tiga nama step pertama | Ambil nama dari `stepSnapshot` tiga baris pertama per `ddclId` menurut `order` lalu `id` (pemecah seri BR5.8) dengan satu kueri jendela (`ROW_NUMBER() <= 3`) |
| 5 | Daftar versi | Ambil `id, versionNumber, title, status` semua versi untuk himpunan `familyId` halaman itu dengan satu kueri, urut `versionNumber` naik |

Pembacaan 2 sampai 5 dilewati bila halaman kosong. Pembacaan 3 dan 4 hanya membaca `stepSnapshot` untuk nama step; nilai `parameterValues` tidak dibaca (NFR2.63).

## Filter, pencarian, dan urutan

- **Judul (BR5.3)**: pencocokan sebagian kata tanpa beda huruf memakai `ILIKE` dengan pola `%escaped%`; tanda persen, garis bawah, dan garis miring terbalik di masukan di-escape sebelum membentuk pola; nilai dikirim sebagai parameter terikat (NFR2.62). Memindai baris versi terbaru (sampai ≈1.500 baris), tanpa indeks (Q2, NFR1.45).
- **Tanggal (BR5.5, NFR4.41)**: awal dan akhir rentang dihitung sebagai instan dari parameter, bukan dengan mengonversi kolom. `dateFrom` menjadi tengah malam hari itu di `REPORT_TIMEZONE`, dan `dateTo` menjadi tengah malam hari berikutnya di zona yang sama sebagai batas atas eksklusif; kolom `createdAt` atau `sentAt` dibandingkan langsung dengan dua instan itu. Dengan begitu perbandingan tidak membungkus kolom dalam fungsi zona waktu dan tetap bisa memakai indeks kolom tersebut. Konversi tengah malam zona dilakukan oleh database (`AT TIME ZONE` pada tanggal parameter) memakai nama zona dari konfigurasi.
- **Status (BR5.4)**: perbandingan sama dengan satu nilai enum pada baris versi terbaru.
- **Urutan (BR5.6)**: urutan status memakai peta tetap (Draft, Sudah Dikirim, Tereksekusi, Di-rollback); `sentAt` kosong di akhir untuk kedua arah; judul diurutkan tanpa beda huruf; pemecah seri `createdAt` turun lalu `familyId`.

## Indeks (Q2 B, NFR4.42)

Migrasi U5 menambah dua indeks sesuai keputusan Anda: `createdAt` dan `status` pada tabel DDCL. Penjelasan jujur tentang manfaatnya:

| Indeks | Dipakai oleh | Catatan |
|---|---|---|
| `(familyId, versionNumber)` unik (sudah ada, U3) | Memilih versi terbaru tiap keluarga (pembacaan 1), pembacaan 5 | Indeks inilah yang paling menentukan kinerja |
| `createdAt` (baru) | Perbandingan rentang `createdAt` dan urutan bawaan; berguna bila perencana memutuskan memindai menurut tanggal | Filter berlaku pada versi terbaru per keluarga, sehingga manfaatnya terbatas pada skala ini; tetap dipasang sesuai keputusan Q2 (B) |
| `status` (baru) | Filter status | Kardinalitas rendah (empat nilai), perencana mungkin mengabaikannya; tetap dipasang sesuai Q2 (B) |
| `sentAt` | Tidak diindeks | Banyak baris kosong dan filter hanya pada versi terbaru; pemindaian ≈1.500 baris memadai; ditambah hanya bila test beban NFR1.40 menunjukkan perlu (NFR1.45) |

Test beban (NFR5.40) adalah penentu: bila p95 melewati NFR1.40, tinjau rencana kueri (`EXPLAIN`) sebelum menambah indeks lain.

## Layar

- Pencarian ditunda 300 ms setelah ketikan terakhir dan permintaan yang sudah tertinggal dibatalkan di klien (`AbortController`); hanya hasil permintaan terbaru dipakai (NFR1.43, BR5.12).
- Filter status dan tanggal dikirim langsung; mengubah filter mengembalikan ke halaman 1.
- Tidak ada pemuatan ulang otomatis di latar belakang dan tidak ada cache di klien; pemuatan ulang hanya lewat tombol Muat ulang atau saat kembali ke Dashboard (BR5.12).

## Anggaran waktu

| Bagian | Anggaran p95 |
|---|---|
| Pembacaan 1 (versi terbaru, filter, urut, halaman) | ≤ 400 ms |
| Pembacaan 2 sampai 5 | ≤ 300 ms total |
| Serialisasi dan jaringan lokal | ≤ 300 ms |
| Total permintaan (NFR1.40) | < 1.000 ms |

Anggaran ini panduan untuk membaca hasil test beban, bukan target tambahan.

## Assumptions & Open Questions

- [assumption] Pernyataan jendela dan `DISTINCT ON` didukung versi PostgreSQL yang dipakai Compose; diverifikasi di Code Generation. Belum dikonfirmasi.
