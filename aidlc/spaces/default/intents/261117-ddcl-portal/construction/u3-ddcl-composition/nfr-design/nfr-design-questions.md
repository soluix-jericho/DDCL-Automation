# NFR Design — u3-ddcl-composition — Questions

## Sources

- [memory] `nfr-requirements/` U3: NFR1.30–NFR1.35 (p95 < 2 detik baca/simpan, < 3 detik versi baru dan bundle, tambahan ≤ 50 ms untuk pemeriksaan lock), NFR2.40–NFR2.51 (batas ukuran, peta role, `writeLimiter`), NFR3.30–NFR3.42 (satu transaksi, UPDATE bersyarat, konfigurasi lock, log JSON), NFR4.30–NFR4.32, NFR5.30 (test wajib dan satu test beban).
- [memory] Review NFR Requirements U3 (READY, empat catatan): batas transaksi 10 detik tidak didefinisikan dan kasus terburuk tak teruji (R-01), nilai `writeLimiter` tidak disebut (R-02), `PATCH /dates` dan durasi permintaan tidak dicatat (R-03), ukuran penyimpanan tidak dihitung (R-04). Diselesaikan di tahap ini.
- [memory] Kode yang sudah ada: `backend/src/writeLimiter.ts` adalah pembatas **konkurensi** (maksimal 4 permintaan tulis sekaligus per proses; kelebihannya dijawab 503 dengan `Retry-After`, bukan 429 per jendela waktu); `backend/src/libraryTx.ts` dan `accountRepository.ts` memakai opsi transaksi Prisma `timeout: 10_000`, `maxWait: 5_000`. Dengan ini batas "transaksi 10 detik" di NFR1.34 adalah opsi itu.
- [memory] `rules.md` BR3.9, BR3.10: lock dan pemeriksaan di dalam transaksi dengan `FOR UPDATE`; `contract-summary.md`: tanpa retry otomatis selain `GET`.
- [assumption] Backend berjalan sebagai satu instance di v1 (Docker Compose lokal), sama seperti U4. Belum dikonfirmasi.

## Q1. [Arsitek] Pembatas tulis untuk rute U3

`writeLimiter` U2 membatasi 4 permintaan tulis serentak per proses (503 bila penuh). Dua puluh pengguna yang menyimpan serentak bisa menyentuh batas itu pada test beban NFR1.30, dan Library berbagi pembatas yang sama (isi besar sampai 24 MiB).

- A. **Instans `writeLimiter` terpisah untuk rute U3 (`createWriteLimiter()` kedua, batas bawaan 4 sekaligus)**; tidak berbagi slot dengan Library sehingga impor besar tidak menahan penyimpanan DDCL. Layar edit menampilkan 503 sebagai "server sibuk, coba lagi" tanpa menghilangkan isian (tanpa retry otomatis). Test beban memakai gelombang yang dibatasi 4 sekaligus, dan satu test mengukur bahwa 503 muncul hanya bila lebih dari 4 serentak
- B. Satu instans bersama dengan Library (batas 4 untuk semuanya)
- C. Instans U3 dengan batas lebih besar (mis. 8)
- X. Other (please specify)

[Answer]: A

## Q2. [Arsitek] Opsi transaksi dan batas tunggu kunci baris

NFR1.34 menyebut batas transaksi 10 detik; kode yang ada memakai `timeout: 10_000` dan `maxWait: 5_000`. `FOR UPDATE` (BR3.10) menunggu tanpa batas bila baris dikunci transaksi lain.

- A. **Pakai opsi yang sama (`timeout` 10 detik, `maxWait` 5 detik) untuk semua transaksi U3 lewat satu fungsi bersama `ddclTx`; tambahkan `SET LOCAL lock_timeout = '3s'` di awal transaksi sehingga menunggu kunci baris lebih dari 3 detik dijawab 503 generik (bukan menggantung)**
- B. Opsi yang sama tanpa `lock_timeout` (menunggu sampai `timeout` transaksi)
- X. Other (please specify)

[Answer]: A

## Q3. [Arsitek/QA] Kasus terburuk pada test beban

R-01: batas NFR2.41 mengizinkan DDCL dengan 200 + 200 baris dan nilai besar, tetapi test beban hanya memakai DDCL kecil.

- A. **Tambahkan satu kasus terburuk di test beban: satu DDCL dengan 200 baris checklist dan 200 baris rollback, tiap baris `parameterValues` sekitar 50 KB; dicek bahwa baca, salin versi baru, dan pasang bundle selesai di bawah batas transaksi 10 detik dan tanpa galat, dicatat waktunya, dengan target p95 NFR1.30 dan NFR1.31 hanya untuk DDCL tipikal (200 baris, nilai kecil)**; bila kasus terburuk gagal, batas di NFR2.41 diturunkan pada Code Generation
- B. Turunkan batas total `parameterValues` per DDCL sekarang (mis. 1 MB total) dan uji kasus terburuk dengan target yang sama
- X. Other (please specify)

[Answer]: A

## Q4. [Arsitek/Dev] Perilaku layar saat lock hilang atau perpanjangan gagal

BR3.9: layar memperpanjang lock tiap 5 menit; BR3.10: tulisan dengan lock habis dijawab 409 `lock_required`; kontrak melarang retry otomatis selain `GET`.

- A. **Layar menampilkan spanduk "Lock habis atau diambil orang lain" dan tombol Ambil lock lagi; isian di layar tetap; pengguna menekan Simpan lagi sendiri sesudah lock kembali (tanpa retry otomatis). Perpanjangan berkala yang gagal (jaringan) dicoba lagi pada interval berikutnya dan menampilkan peringatan setelah dua kegagalan beruntun**
- B. Layar mengambil lock lagi dan mengulang simpan otomatis satu kali
- X. Other (please specify)

[Answer]: A

## Q5. [Arsitek/Ops] Pencatatan kejadian dan durasi

R-03: `PATCH /dates` belum ada di daftar log, dan p95 hanya bisa diukur lewat test beban.

- A. **Satu pembantu `DdclEventLog` yang menulis log JSON seragam (`event`, `ddclId`, `userId`, `fromStatus`, `toStatus`, tanpa isi isian) untuk semua kejadian NFR3.40 ditambah `dates_changed` (hanya nama field yang berubah, tanpa nilai); durasi permintaan dicatat dari log permintaan Fastify yang sudah ada (`responseTime`), dan p95 diverifikasi lewat test beban serta dapat dibaca dari log**
- B. Hanya log kejadian NFR3.40 tanpa `dates_changed`; p95 hanya dari test beban
- X. Other (please specify)

[Answer]: A

## Consolidated Summary Confirmation

Does this all look correct before I generate the artifact?

- Looks correct
- Request changes

[Answer]: Looks correct
