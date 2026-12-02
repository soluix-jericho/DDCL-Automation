# NFR Requirements — u5-portal-reporting — Questions

## Sources

- [memory] `requirements.md` NFR1 (interaksi filter rekap di bawah 2 detik; di bawah 20 pengguna aktif; ratusan DDCL per tahun), NFR2 (semua endpoint wajib sesi), NFR3, NFR4, NFR5 (coverage 80%), NFR6 (tidak berlaku untuk U5).
- [memory] U5 `rules.md` BR5.3 (maks 200 karakter pencarian), BR5.5 (zona waktu `REPORT_TIMEZONE`, bawaan Asia/Jakarta), BR5.7 (25 per halaman), BR5.9 (hanya membaca, satu pandangan data konsisten), BR5.11 (viewer ke atas), BR5.12 (permintaan terbaru, 300 ms), BR5.16 (jumlah pembacaan tetap, indeks dan batas waktu ditetapkan di NFR); U5 `functional-spec.md`.
- [memory] NFR U1 sampai U4: stack tetap (Fastify, Prisma, PostgreSQL, React 18 + Vite + Tailwind v3, Vitest, ESLint + Prettier), sesi dan role (U4), `writeLimiter` untuk rute tulis (U2), log JSON Fastify ke stdout, batas transaksi 10 detik, indeks unik `(familyId, versionNumber)` dan `parentDdclId` (U3). U5 mewarisinya dan hanya menanyakan hal yang baru. Penomoran U5 memakai sub-nomor mulai dari .40 (NFR1, NFR3, NFR4), .60 (NFR2), .40 (NFR5) agar tidak bentrok dengan U1 sampai U4.
- [assumption] Tidak ada cache hasil daftar di v1; setiap permintaan dihitung dari database (BR5.9). Belum dikonfirmasi.

## Q1. [Arsitek] Skala dan target waktu daftar rekap

Skala v1: ratusan DDCL per tahun. U3 memakai asumsi sampai 2.000 DDCL (termasuk versi) dan 20 pengguna serentak.

- A. **Skala sampai 2.000 DDCL termasuk versi (≈1.500 keluarga) dan 20 pengguna serentak; satu `GET /api/v1/ddcls` (25 baris, dengan filter, cari, dan urutan apa pun) p95 di bawah 1 detik, dan interaksi layar rekap di bawah 2 detik (NFR1)**; diuji dengan satu test beban seperti U2 sampai U4, memakai data seed U3 yang sama
- B. Skala atau target lain (sebutkan)
- X. Other (please specify)

[Answer]: A

## Q2. [Arsitek] Indeks dan cara menghitung versi terbaru

BR5.16 meminta jumlah pembacaan tetap. Versi terbaru tiap keluarga dicari lewat `familyId` dan `versionNumber` (sudah dilayani indeks unik U3). Cari judul memakai pencocokan sebagian kata yang tidak bisa memakai indeks biasa.

- A. **Tanpa indeks baru dan tanpa migrasi; cari judul memindai tabel (cukup untuk ribuan baris); test beban Q1 yang membuktikan; bila p95 melewati target, indeks ditambah lewat migrasi di Code Generation setelah test gagal, bukan sebelumnya**
- B. Tambah indeks sekarang pada `createdAt` dan `status` lewat migrasi U5
- X. Other (please specify)

[Answer]: B

## Q3. [Keamanan] Batas input dan pembatasan laju

`GET /ddcls` hanya membaca sehingga tidak ikut `writeLimiter` (rute tulis). Parameter datang dari pengguna yang sudah login.

- A. **Batas input: `search` maks 200 karakter (BR5.3), `page` maks 100.000, panjang query string total maks 2 KB; parameter berulang atau tak dikenal diabaikan; tanpa pembatas laju khusus untuk baca (pengguna terautentikasi, skala kecil); tak ada data DDCL di pesan galat 400**
- B. Pembatas laju baca (sebutkan batasnya)
- X. Other (please specify)

[Answer]: A

## Q4. [Arsitek/Dev] Log dan metrik

NFR U3 melarang isi DDCL masuk ke log. Teks pencarian bisa memuat nama sistem atau host.

- A. **Satu baris log JSON per permintaan daftar (log permintaan Fastify yang sudah ada) dengan: durasi, jumlah baris dikembalikan, `total`, status; filter dicatat hanya sebagai ada atau tidak (`hasSearch`, `hasStatus`, `hasDate`), bukan nilai pencariannya; tanpa judul, nama step, atau nama pembuat; permintaan lebih lambat dari 2 detik dicatat pada tingkat warn**
- B. Catat juga nilai filter lengkap
- X. Other (please specify)

[Answer]: A

## Q5. [Arsitek] Konfigurasi zona waktu dan pustaka frontend

BR5.5 memakai `REPORT_TIMEZONE`. Layar butuh tabel, pilihan versi, dan navigasi kiri.

- A. **`REPORT_TIMEZONE` berupa nama zona IANA, bawaan `Asia/Jakarta`, divalidasi saat start (nama tidak sah menggagalkan start dengan pesan yang menyebut kuncinya), ditambahkan ke contoh env dan Compose; frontend tetap tanpa pustaka baru (tanpa library router atau tabel; navigasi kiri dengan komponen dan Tailwind yang ada); tanggal ditampilkan dalam format dan zona yang sama dengan editor U3**
- B. Konfigurasi atau pustaka lain (sebutkan)
- X. Other (please specify)

[Answer]: A

## Assumptions & Open Questions

- [assumption] Lihat Sources: tidak ada cache hasil daftar di v1. Bila ada yang keliru, sebutkan di jawaban.

## Consolidated Summary Confirmation

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
