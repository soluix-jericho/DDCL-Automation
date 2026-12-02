# NFR Design — u5-portal-reporting — Questions

## Sources

- [memory] U5 `nfr-requirements/`: NFR1.40–NFR1.45, NFR2.60–NFR2.66, NFR3.40–NFR3.47, NFR4.40–NFR4.42, NFR5.40; keputusan Anda di `nfr-requirements-questions.md` (Q1 A skala dan target, Q2 B indeks `createdAt` dan `status`, Q3 A batas input tanpa pembatas laju baca, Q4 A log tanpa nilai pencarian, Q5 A zona waktu dan tanpa pustaka baru).
- [memory] Temuan pemeriksaan NFR Requirements: tingkat isolasi untuk pandangan data konsisten (NFR3.41) belum ditetapkan; indeks `createdAt` dan `status` tidak dikaitkan dengan kueri yang memakainya; batas waktu 5 detik belum ada mekanisme dan belum tercatat sebagai asumsi.
- [memory] Kode saat ini: `ddclTx` U3 memakai transaksi Prisma dengan `timeout` 10 detik dan `lock_timeout` 3 detik; penangan galat `app.ts` hanya memetakan `ServiceBusyError` ke 503.
- [assumption] Desain di bawah dibuat sebelum pertanyaan ini dijawab (urutan tahap terbalik); setelah Anda menjawab dan mengonfirmasi, dokumen desain ditinjau ulang terhadap jawaban dan disimpan ulang. Belum dikonfirmasi.

## Q1. [Arsitek] Tingkat isolasi pembacaan daftar

NFR3.41 meminta `total`, baris, dan daftar versi berasal dari satu keadaan data walau DDCL disimpan di sela pembacaan. Bawaan PostgreSQL (`READ COMMITTED`) mengambil gambaran baru tiap pernyataan.

- A. **Satu transaksi baca saja dengan isolasi `REPEATABLE READ`** untuk kelima pembacaan daftar: satu gambaran data, tidak memblokir penulis, dan tidak bisa gagal karena konflik karena hanya membaca
- B. Isolasi bawaan; terima bahwa `total` dan baris bisa sesekali berbeda satu baris saat ada penyimpanan serentak
- X. Other (please specify)

[Answer]: A

## Q2. [Arsitek] Batas waktu kueri daftar

NFR3.42 menyebut batas 5 detik tetapi angkanya belum dikonfirmasi dan mekanismenya belum ada.

- A. **`statement_timeout` 5 detik dan batas transaksi 6 detik, dibaca dari konfigurasi dengan nilai bawaan itu; melewati batas dijawab 503 generik dengan Retry-After dan layar menampilkan "Gagal memuat rekap" dengan tombol Coba lagi**
- B. Batas lain (sebutkan angkanya)
- X. Other (please specify)

[Answer]: A

## Q3. [Arsitek] Indeks untuk filter tanggal dikirim

Anda sudah memilih indeks `createdAt` dan `status` (NFR Requirements Q2 B). Filter dan urutan "Tanggal dikirim" memakai `sentAt`, yang tidak punya indeks. Filter berlaku pada versi terbaru tiap keluarga (sekitar 1.500 baris), sehingga indeks apa pun hanya bermanfaat terbatas pada skala ini.

- A. **Tetap `createdAt` dan `status` saja; `sentAt` tidak diindeks; ditambah hanya bila test beban p95 melewati 1 detik**
- B. Tambahkan juga indeks `sentAt` sekarang
- X. Other (please specify)

[Answer]: A

## Assumptions & Open Questions

- [assumption] Lihat Sources: urutan penyusunan dokumen desain terbalik dari prosedur; dokumen ditinjau dan disimpan ulang setelah konfirmasi ringkasan.

## Consolidated Summary Confirmation

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
