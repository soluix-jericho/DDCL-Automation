# Functional Design — u5-portal-reporting — Questions

## Sources

- [memory] `unit-of-work.md` U5: daftar semua DDCL (judul, pembuat, tanggal, status), filter status/tanggal, pencarian judul, layar Dashboard; hanya membaca data U3, tidak mengubahnya; keputusan tampilan versi sudah diselesaikan di Contract Design (dikelompokkan per keluarga versi).
- [memory] `requirements.md` FR8 (rekap memuat judul, pembuat, tanggal dibuat, tanggal dikirim, status, dan object/step yang dipakai), FR8.1 (filter status dan tanggal, cari judul), NFR1 (interaksi filter rekap di bawah 2 detik; ratusan DDCL per tahun, di bawah 20 pengguna).
- [memory] `stories.md` US5.1 (AC5.1.1 daftar dengan judul, pembuat, tanggal dibuat, tanggal kirim, status; AC5.1.2 keadaan kosong dengan tombol membuat DDCL pertama) dan US5.2 (AC5.2.1 cari judul, AC5.2.2 filter status).
- [memory] `contract-summary.md` Contract 5: `GET /api/v1/ddcls` dengan query `status`, `dateFrom`, `dateTo`, `search`; Contract 3 dan U3 `rules.md` BR3.15: satu baris per keluarga versi (`familyId`), memuat versi terbaru dan `versions` (id, versionNumber, title, status) naik menurut `versionNumber`.
- [memory] Kode saat ini: `DdclDocument` punya `status` (empat nilai), `createdAt`, `sentAt`, `executedAt`, `rolledBackAt`, `createdByUserId`, `familyId`, `versionNumber`; `ChecklistItem` menyimpan `stepSnapshot`; `GET /ddcls` belum ada; rute `GET` berperan minimal viewer (`roles.ts`); `App.tsx` punya lima tab (Library, Susun DDCL, Unduh Excel, Akun, Audit) dan membuka DDCL lewat state `ddclId` di tab Susun DDCL.
- [assumption] Semua pengguna yang sudah login, termasuk viewer, boleh melihat seluruh rekap (tidak ada kepemilikan per-DDCL di v1). Belum dikonfirmasi.
- [assumption] Pencarian judul tidak membedakan huruf besar/kecil dan mencocokkan sebagian kata; filter status memilih satu status; batas tanggal `dateFrom`/`dateTo` inklusif dengan batas hari mengikuti zona waktu server. Belum dikonfirmasi.
- [assumption] DDCL tanpa pembuat (baris lama sebelum U4) tampil dengan keterangan "Tidak diketahui", bukan dibuang dari rekap. Belum dikonfirmasi.

## Q1. [Produk] Tanggal mana yang dipakai filter tanggal

Rekap punya dua tanggal: tanggal dibuat dan tanggal dikirim (kosong untuk DDCL yang belum dikirim). Kontrak hanya menyebut `dateFrom` dan `dateTo` tanpa menyebut tanggal yang mana (FR8.1).

- A. Selalu tanggal dibuat
- B. Pengguna memilih lewat pilihan "Tanggal dibuat / Tanggal dikirim" di samping isian tanggal (bawaan: tanggal dibuat); DDCL yang belum dikirim tidak ikut bila memilih tanggal dikirim
- C. Tanggal rilis di header Release Document (isian `date`)
- X. Other (please specify)

[Answer]: B

## Q2. [Produk] Filter dan pencarian terhadap DDCL yang punya beberapa versi

Satu baris mewakili satu DDCL asli beserta semua revisinya (v2, v3, dst.) dan menampilkan status serta tanggal versi terbaru. Contoh: v1 berstatus Sudah Dikirim, v2 masih Draft; baris menampilkan Draft. Perlu diputuskan filter "Sudah Dikirim" menyertakan baris itu atau tidak.

- A. Semua filter (status dan tanggal) dicocokkan dengan versi terbaru yang tampil di baris, sehingga yang terlihat selalu sesuai dengan filter; judul revisi selalu "<judul asli> vN", jadi pencarian judul cukup memakai judul versi terbaru
- B. Baris tampil bila salah satu versi di keluarganya cocok dengan filter; baris tetap menampilkan versi terbaru dan menandai versi yang cocok
- X. Other (please specify)

[Answer]: A

## Q3. [Produk] "Object/step yang dipakai" di rekap

FR8 mewajibkan rekap memuat object/step yang dipakai, tetapi AC5.1.1 hanya menyebut judul, pembuat, dua tanggal, dan status. Isi checklist lengkap tetap dibuka lewat DDCL itu sendiri.

- A. Satu kolom jumlah step di versi terbaru (mis. "7 step")
- B. Jumlah step dan nama tiga step pertama berurutan, sisanya "+N lainnya" (mis. "7 step: Backup DB, Deploy API, Restart Service +4 lainnya")
- C. Tidak ditampilkan di v1 (mengurangi FR8; dicatat sebagai deviasi)
- X. Other (please specify)

[Answer]: B

## Q4. [Produk] Urutan daftar dan klik baris

- A. Urutan bawaan versi terbaru yang paling baru dibuat di atas; pengguna bisa mengurutkan lewat klik judul kolom (judul, tanggal dibuat, tanggal dikirim, status); mengklik baris atau memilih versi di pilihan versi membuka DDCL itu di tab Susun DDCL (aturan lock dan read-only U3 tetap berlaku)
- B. Urutan tetap (terbaru di atas), tanpa pengurutan oleh pengguna; klik baris membuka DDCL seperti A
- X. Other (please specify)

[Answer]: A

## Q5. [Teknis] Banyak baris dan penomoran halaman

NFR1 menyebut ratusan DDCL per tahun dan interaksi filter di bawah 2 detik.

- A. Paging di server, 25 keluarga per halaman, dengan jumlah total ditampilkan ("Menampilkan 1–25 dari 130"); filter dan cari dijalankan di database
- B. Muat semua keluarga sekaligus tanpa paging; filter dan cari dijalankan di database; tanpa batas halaman
- X. Other (please specify)

[Answer]: A

## Q6. [Produk] Letak Dashboard di portal

- A. Tab baru "Dashboard" sebagai tab pertama dan halaman awal setelah login; tombol "Buat DDCL pertama" pada keadaan kosong membuka tab Susun DDCL (hanya muncul untuk editor/admin; viewer melihat pesan tanpa tombol)
- B. Tab baru "Dashboard" di urutan terakhir; halaman awal tetap Library
- X. Other (please specify)

[Answer]: A, kalau bisa navbar di kiri ya jgn di atas

## Assumptions & Open Questions

- [assumption] Lihat asumsi pada bagian Sources: semua pengguna login boleh melihat rekap; pencarian tidak peka huruf besar/kecil dan mencocokkan sebagian kata; satu status per filter; batas tanggal inklusif; DDCL tanpa pembuat tampil sebagai "Tidak diketahui". Bila ada yang keliru, sebutkan di jawaban.

## Consolidated Summary Confirmation

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
