# NFR Requirements — u3-ddcl-composition — Tech Stack Decisions

Sumber: U1, U2, dan U4 `tech-stack-decisions.md` (stack proyek tetap, tidak dipilih ulang), `team.md` ## Testing Posture, `rules.md` BR3.9, BR3.10, BR3.18, jawaban `nfr-requirements-questions.md` Q3, Q4, Q5.

| Lapisan | Pilihan | Rasional |
|---|---|---|
| Backend, ORM, database, testing, lint | Warisan U1 sampai U4: Fastify, Prisma, PostgreSQL, Vitest, ESLint + Prettier | Skema U3 memperluas skema yang ada lewat migrasi Prisma; tidak ada pustaka backend baru. |
| Konkurensi | Transaksi Prisma dengan kunci baris `FOR UPDATE` (kueri mentah) dan UPDATE bersyarat | BR3.8, BR3.9, BR3.10 membutuhkan atomisitas di database; tanpa dependensi baru. |
| Pembatas laju | `writeLimiter` U2 untuk rute tulis U3 | Q4 (A); tidak ada pembatas baru. |
| Konfigurasi | Variabel lingkungan batas lock (bawaan 15 menit) dan interval perpanjangan (bawaan 5 menit), divalidasi saat start; ditambahkan ke contoh env dan Compose | Q4 (A); BR3.9. |
| Log | Pencatat JSON Fastify yang sudah ada | Q5 (A); tidak ada log audit baru (NFR3.42). |
| Frontend | React 18, Vite, dan Tailwind v3 warisan U2, tanpa pustaka baru; layar edit memperpanjang lock tiap 5 menit selama tab terbuka | Cukup dengan komponen yang ada. |

## Persyaratan Pengujian

| ID | Requirement |
|---|---|
| NFR5.30 | Coverage baris minimal 80% (scope `mvp`, NFR5) untuk kode U3, test berjalan di CI. Test wajib: batas ukuran header dan nilai (NFR2.40, NFR2.41, termasuk tepat di batas dan satu di atasnya), alur status satu arah dan 409 pada dua permintaan serentak, lock (ambil, perpanjang, habis, milik orang lain, lepas idempoten) dan 409 `lock_required` di tengah penyimpanan, read-only 403 pada DDCL yang sudah dikirim, penataan posisi rapat dari 1, bundle dan duplikasi (tanpa penyimpanan sebagian), pembuatan versi (judul, salinan penuh, 409 `newer_version_exists`, pelanggaran unik serentak), penghapusan Draft oleh admin saja, validasi konfigurasi lock saat start (interval ≥ separuh batas gagal start), migrasi data lama (BR3.18), tidak ada isi DDCL di log, 403 per role untuk setiap rute U3 (NFR2.50), serta seluruh suite U1 sampai U4 dijalankan ulang sebagai regresi. Satu test beban sesuai NFR1.30 sampai NFR1.33. |

## Alternatif yang Dipertimbangkan

| Lapisan | Alternatif | Mengapa tidak dipilih |
|---|---|---|
| Lock | Penyimpanan lock di memori proses atau Redis | Tidak tahan restart dan menambah layanan; kolom di baris DDCL cukup (BR3.9). |
| Lock kedaluwarsa | Tugas latar belakang yang melepas lock | Tidak diperlukan; lock tua dianggap lepas saat dibaca (BR3.9). |
| Pembatas laju | Batas laju khusus untuk perpanjangan lock | Satu perpanjangan per 5 menit sudah jauh di bawah `writeLimiter` (NFR2.45). |
| Audit | Jenis kejadian DDCL baru di tabel audit U4 | Mengubah enum tertutup U4; log JSON cukup untuk v1 (NFR3.42). |

## Assumptions & Open Questions

None.
