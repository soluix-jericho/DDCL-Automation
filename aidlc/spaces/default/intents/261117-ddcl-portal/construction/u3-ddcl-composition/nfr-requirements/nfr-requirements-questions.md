# NFR Requirements — u3-ddcl-composition — Questions

## Sources

- [memory] `requirements.md` NFR1–NFR6 dan NFR U1, U2, U4: stack sudah diputuskan (Fastify, Prisma, PostgreSQL, React + Vite + Tailwind, log JSON ke stdout), sesi dan role dari U4, pola satu transaksi dan batas ukuran dari U2. U3 mewarisinya dan hanya menanyakan hal yang baru.
- [memory] U3 `rules.md`: BR3.1 (batas panjang field header "ditetapkan di NFR"), BR3.4 (batas ukuran nilai isian), BR3.9 (batas lock 15 menit dibaca dari konfigurasi, perpanjangan tiap 5 menit), BR3.10 (transaksi dengan kunci baris), BR3.14 (salin penuh saat revisi), BR3.18 (migrasi data lama).
- [memory] `contract-summary.md`: target interaksi UI di bawah 2 detik (NFR1), tanpa retry otomatis selain `GET`.

## Q1. [Arsitek] Batas ukuran field header

BR3.1 mewajibkan batas panjang tiap field header; angkanya belum ada.

- A. **Judul maks 200 karakter; Impacted System, Environment, Phase/Release # maks 200 karakter; Release Objective dan Technical Change maks 5.000 karakter** — cukup untuk teks tipikal template, melindungi layar dan ekspor Excel dari input berlebihan
- B. Batas lain (sebutkan)
- X. Other (please specify)

[Answer]: A

## Q2. [Arsitek] Batas ukuran DDCL dan nilai isian

BR3.4 mewajibkan batas ukuran nilai isian per variabel, dan DDCL perlu batas jumlah baris.

- A. **Maks 200 baris checklist dan 200 baris rollback per DDCL; nilai satu variabel maks 5.000 karakter; total `parameterValues` satu baris maks 50 KB; catatan rollback maks 500 karakter** — DDCL BCAS tipikal puluhan baris; batas ini menjaga satu transaksi penyalinan revisi (BR3.14) tetap kecil dan di bawah batas transaksi 10 detik
- B. Batas lain (sebutkan)
- X. Other (please specify)

[Answer]: A

## Q3. [Arsitek] Skala dan target waktu

Skala v1: puluhan pengguna, ratusan DDCL per tahun, satu pemegang lock per DDCL.

- A. **Asumsi sampai 2.000 DDCL (termasuk versi) dan 20 pengguna serentak; baca satu DDCL lengkap dan simpan satu perubahan baris di bawah 2 detik (NFR1); buat versi baru (salin penuh) dan pasang bundle di bawah 3 detik pada DDCL 200 baris**; tanpa indeks khusus selain `familyId` dan `parentDdclId`. Diuji dengan satu test beban seperti U2 dan U4
- B. Skala atau target lain (sebutkan)
- X. Other (please specify)

[Answer]: A

## Q4. [Arsitek/Dev] Perpanjangan lock dan pembatasan laju

Layar edit memperpanjang lock tiap 5 menit (BR3.9) dan tulis DDCL berpindah lewat banyak rute kecil.

- A. **Perpanjangan lock memakai rute `POST /lock` yang sudah ada, tanpa batas laju khusus; rute tulis U3 memakai pembatas laju tulis U2 (`writeLimiter`) yang sudah berlaku; batas lock (15 menit) dan interval perpanjangan (5 menit) dibaca dari konfigurasi dengan nilai bawaan itu, divalidasi saat start (interval harus kurang dari separuh batas)**
- B. Pengaturan lain (sebutkan)
- X. Other (please specify)

[Answer]: A

## Q5. [Arsitek] Konsistensi, kegagalan, dan log

BR3.10 sudah menetapkan kunci baris dan UPDATE bersyarat. Yang tersisa: bagaimana kegagalan dan kejadian penting dicatat.

- A. **Semua perubahan satu transaksi (semua berhasil atau tidak sama sekali); kesalahan database dijawab 500 generik tanpa detail (BR1.5 U1); log JSON mencatat tiap perubahan status, pembuatan versi, penghapusan DDCL, pengambilan dan pelepasan lock (id DDCL, id pengguna, status lama dan baru) tanpa isi header atau nilai isian; kejadian status, versi, dan hapus juga ditulis ke log audit U4 bila mekanismenya menerima jenis kejadian baru, selain itu cukup log JSON**
- B. Pencatatan lain (sebutkan)
- X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
