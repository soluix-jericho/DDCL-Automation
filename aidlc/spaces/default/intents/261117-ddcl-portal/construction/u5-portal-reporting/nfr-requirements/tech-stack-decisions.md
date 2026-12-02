# NFR Requirements — u5-portal-reporting — Tech Stack Decisions

Sumber: U1 sampai U4 `tech-stack-decisions.md` (stack proyek tetap, tidak dipilih ulang), `team.md` ## Testing Posture, U5 `rules.md` BR5.5, BR5.16, jawaban `nfr-requirements-questions.md` Q1, Q2, Q5.

| Lapisan | Pilihan | Rasional |
|---|---|---|
| Backend, ORM, database, testing, lint | Warisan U1 sampai U4: Fastify, Prisma, PostgreSQL, Vitest, ESLint + Prettier | U5 menambah satu rute baca; tidak ada pustaka backend baru. |
| Kueri daftar | Kueri mentah berparameter untuk pengelompokan per keluarga, filter, urutan, dan paging; pengambilan nama pembuat, jumlah step, tiga nama step, dan versi untuk satu halaman dalam jumlah pembacaan tetap | Prisma tidak mengekspresikan "versi terbaru per keluarga" dengan urutan dan paging di database secara efisien; NFR1.42, NFR2.62. |
| Zona waktu | Konversi hari dilakukan di database memakai zona dari `REPORT_TIMEZONE` (nama IANA), divalidasi saat start | Satu aturan batas hari (BR5.5); tanpa pustaka tanggal baru. |
| Indeks | Migrasi Prisma U5 menambah indeks pada `createdAt` dan `status` tabel DDCL | Q2 (B); NFR4.42. |
| Pembatas laju | Tidak ada untuk rute baca | Q3 (A); `writeLimiter` U2 hanya untuk rute tulis. |
| Log | Pencatat JSON Fastify yang sudah ada | Q4 (A); NFR3.44 sampai NFR3.47. |
| Frontend | React 18, Vite, Tailwind v3 warisan U1 sampai U4, tanpa pustaka baru (tanpa library router atau tabel); navigasi kiri dengan komponen dan Tailwind yang ada | Q5 (A); NFR2.65. |

## Persyaratan Pengujian

| ID | Requirement |
|---|---|
| NFR5.40 | Coverage baris minimal 80% (scope `mvp`, NFR5) untuk kode U5, test berjalan di CI. Test wajib: bentuk baris per keluarga dengan satu dan banyak versi (BR5.1), keadaan kosong dengan dan tanpa filter (BR5.2), pencarian (huruf besar kecil, karakter khusus, spasi saja, tepat 200 dan 201 karakter), filter status terhadap versi terbaru, filter tanggal dibuat dan dikirim pada batas inklusif dan zona waktu, `sentAt` kosong, urutan semua kolom dengan pemecah seri dan `sentAt` kosong di akhir, paging (halaman pertama, terakhir, melampaui akhir, `total`), jumlah dan tiga nama step dari snapshot (termasuk step yang sudah dihapus dari Library dan baris ganda), pembuat kosong, 401 dan 403 per role dan pendaftaran di `ROUTE_ROLES`, validasi sekaligus 400, header `no-store`, tidak ada tulisan ke database, tidak ada nilai pencarian di log, kegagalan database 503, validasi `REPORT_TIMEZONE`, migrasi indeks, komponen layar (memuat, gagal, kosong dua jenis, daftar, pilihan versi, klik baris, navigasi kiri dengan menu per role, keadaan filter dipertahankan), serta seluruh suite U1 sampai U4 dijalankan ulang sebagai regresi. Satu test beban sesuai NFR1.40. |

## Alternatif yang Dipertimbangkan

| Lapisan | Alternatif | Mengapa tidak dipilih |
|---|---|---|
| Cache | Cache hasil daftar di memori | Data harus segar setelah DDCL disimpan; skala kecil tidak membutuhkannya. |
| Pencarian | Indeks teks penuh atau trigram sekarang | Berlebihan untuk ribuan baris; dipertimbangkan bila skala melewati NFR1.44 (NFR1.45). |
| Frontend | Pustaka tabel atau router | Satu tabel dan satu layar; komponen yang ada cukup (NFR2.65). |
| Query | Satu kueri Prisma per baris untuk detail | Melanggar NFR1.42. |

## Assumptions & Open Questions

None.
