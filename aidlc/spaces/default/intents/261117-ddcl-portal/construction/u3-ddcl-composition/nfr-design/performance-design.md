# NFR Design — u3-ddcl-composition — Performance

Sumber: `nfr-requirements/performance-requirements.md` (NFR1.30–NFR1.34), `scalability-requirements.md` (NFR1.35), `functional-spec.md`, `rules.md` BR3.3, BR3.5, BR3.6, BR3.10, BR3.14, jawaban `nfr-design-questions.md` Q1, Q2, Q3.

## Pola Performa

| Pola | Desain | Melayani |
|---|---|---|
| Baca DDCL lengkap | `GET /ddcls/{id}` menjalankan tiga kueri berindeks tanpa cache: header (+ info lock), `ChecklistItem` berurutan menurut `order`, `RollbackItem` berurutan menurut `order`, ditambah satu kueri `versions` per `familyId` (BR3.15). Tidak ada N+1: tidak ada kueri per baris. | NFR1.30 |
| Tulis satu baris | Satu transaksi `ddclTx`: kunci baris header `FOR UPDATE` (cek status dan lock, BR3.10), ubah, perbarui `lockedAt` dalam transaksi yang sama. Perpanjangan lock menumpang pada tulisan, bukan kueri tambahan. | NFR1.30, NFR1.33 |
| Salin versi baru dan pasang bundle | Penyisipan set-based: id baris baru dibuat di aplikasi sehingga `createMany` cukup tiga sisipan (header, checklist, rollback) dan pemetaan `checklistItemId` tidak memerlukan kueri balik. Pasang bundle membaca anggota bundle satu kali lalu `createMany`. | NFR1.31 |
| Penataan posisi | Geser dan rapatkan posisi dengan satu `UPDATE ... WHERE ddclId = ? AND "order" >= ?` per perubahan, bukan satu `UPDATE` per baris. | NFR1.30 |
| Tanpa cache | Tidak ada cache dalam proses: lock dan status harus selalu segar (BR3.9, BR3.10), dan skala v1 tidak membutuhkannya. | NFR1.30 |
| Batas ukuran masuk | Batas badan permintaan per rute U3 256 KB (NFR2.41); validasi skema sebelum menyentuh database. | NFR1.34 |

## Pembatas Tulis dan Opsi Transaksi (Q1, Q2)

- **Pembatas tulis**: satu instans `createWriteLimiter()` kedua khusus rute tulis U3 (batas bawaan 4 permintaan tulis sekaligus per proses, kelebihannya dijawab 503 dengan `Retry-After`). Tidak berbagi slot dengan Library, sehingga impor besar (badan sampai 24 MiB) tidak menahan penyimpanan DDCL. Ini adalah pembatas konkurensi, bukan batas laju per jendela waktu: tidak ada 429. NFR2.45 yang menyebut "batas laju" dibaca sebagai batas konkurensi ini.
- **Opsi transaksi**: fungsi bersama `ddclTx` memakai `timeout` 10 detik dan `maxWait` 5 detik (nilai yang sama dengan `libraryTx.ts`); itulah "batas transaksi 10 detik" di NFR1.34. Di awal tiap transaksi `SET LOCAL lock_timeout = '3s'` sehingga menunggu kunci baris lebih dari 3 detik gagal cepat sebagai 503 generik (lihat `reliability-design.md`).

## Anggaran Latensi

| Tahap | Anggaran |
|---|---|
| Pemeriksaan sesi dan role (U4, NFR1.21) | ≤ 50 ms |
| Pemeriksaan lock dan status di awal transaksi (NFR1.33) | ≤ 50 ms |
| Kueri atau sisipan isi (DDCL 200 + 200 baris, nilai kecil) | sisa anggaran di bawah 2 detik (baca, simpan) atau 3 detik (versi baru, bundle) |

## Verifikasi (Q3)

Test beban Build and Test (satu berkas, seperti U2 dan U4):

1. **Tipikal**: 2.000 DDCL (kebanyakan kecil, beberapa 200 + 200 baris dengan nilai kecil), 20 pengguna serentak yang dibatasi pembatas tulis (gelombang 4 sekaligus), mengukur p95 NFR1.30–NFR1.33. Test juga menegaskan 503 hanya muncul bila lebih dari 4 tulis serentak.
2. **Kasus terburuk**: satu DDCL dengan 200 baris checklist dan 200 baris rollback, tiap baris `parameterValues` sekitar 50 KB. Baca, salin versi baru, dan pasang bundle harus selesai di bawah batas transaksi 10 detik tanpa galat; waktunya dicatat. Target p95 NFR1.30 dan NFR1.31 berlaku hanya untuk kasus tipikal. Bila kasus terburuk gagal, Code Generation menurunkan batas NFR2.41 (perubahan itu dicatat di artefak U3, bukan diam-diam).

## Assumptions & Open Questions

None.
