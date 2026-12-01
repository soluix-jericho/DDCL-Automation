# NFR Design — u3-ddcl-composition — Reliability

Sumber: `nfr-requirements/reliability-requirements.md` (NFR3.30–NFR3.35, NFR4.31, NFR4.32), `rules.md` BR3.8–BR3.10, BR3.14, BR3.16, BR3.18, `aidlc/spaces/default/memory/phases/construction.md` ## Error Handling, jawaban `nfr-design-questions.md` Q2, Q4.

## Pola Ketahanan

| Pola | Desain | NFR |
|---|---|---|
| Satu transaksi per perubahan | `ddclTx(fn)` membungkus `prisma.$transaction` dengan `timeout` 10 detik, `maxWait` 5 detik, dan `SET LOCAL lock_timeout = '3s'` di awal. Semua perubahan multi-baris (tambah step + rollback, duplikasi, bundle, pindah/hapus + perapatan, versi baru, hapus DDCL, status + pelepasan lock) berjalan di dalamnya: semua berhasil atau tidak ada yang tersimpan. | NFR3.30 |
| UPDATE bersyarat | `submit`, `execute`, `rollback`, dan pengambilan lock memakai `UPDATE ... WHERE status = <diharapkan>` (dan syarat lock) lalu memeriksa jumlah baris terdampak; 0 baris dijawab 409. Pelanggaran unik `(familyId, versionNumber)` dipetakan ke 409 `newer_version_exists`. | NFR3.31 |
| Pemetaan galat | Galat dikelompokkan: kesalahan bisnis (400, 403, 404, 409 dengan kode), kelebihan beban (503 `Retry-After`), dan lainnya (500 generik tanpa detail, dicatat di level error). Pengenalan lewat Prisma: `lock_timeout` 3 detik (SQLSTATE `55P03`) dikenali dari `P2010` dengan `meta.code = '55P03'` atau pesan `lock timeout` → 503; kolam habis `P2024` atau `P2028` "Unable to start a transaction" → 503; transaksi yang melewati `timeout` 10 detik (`P2028` kedaluwarsa) → 503 generik; deadlock `40P01` atau `P2034` → seluruh transaksi diulang **satu kali** (belum ada yang tersimpan, jadi aman; kejadian log ditulis setelah commit sehingga ulang tidak menggandakannya) lalu 409 `RetryExhausted` seperti Library. Deadlock lintas Unit mungkin terjadi (kunci kunci-bersama pada `Step` lewat `ChecklistItem.stepId` versus `FOR UPDATE` Library) dan ditangani oleh ulang satu kali itu. Tidak ada retry otomatis di klien selain `GET`. | NFR3.32 |
| Lock tidak bisa dilewati | Pemeriksaan lock dan status ada di dalam transaksi yang mengubah isi (BR3.10); lock yang habis di tengah penyimpanan menjadi 409 `lock_required`. Lock tua dianggap lepas tanpa tugas latar belakang. | NFR3.33 |
| Konfigurasi lock tervalidasi | `loadLockConfig()` dibaca saat start: batas (bawaan 15 menit) dan interval (bawaan 5 menit) bilangan bulat positif, interval < separuh batas; selain itu backend gagal start dengan pesan yang menyebut variabelnya. Jam selalu jam database. | NFR3.34 |
| Migrasi | Satu migrasi Prisma bertransaksi (kolom nullable, isi baris lama, lalu constraint wajib dan unik) didahului skrip cadangan pra-migrasi U2 yang tetap berlaku; gagal berarti tidak ada yang berubah. | NFR4.31 |
| Durabilitas | Satu-satunya penghapusan adalah `DELETE` Draft oleh admin; revisi tidak mengubah versi asal; tidak ada penghapusan otomatis. | NFR4.32 |
| Ketersediaan | Docker Compose lokal; tidak ada failover atau replikasi. Pemulihan lewat cadangan pra-migrasi dan cadangan database operator. | NFR3.35 |

## Perilaku Layar Saat Lock Bermasalah (Q4)

- Perpanjangan lock berkala tiap 5 menit selama layar edit terbuka. Perpanjangan yang gagal (jaringan) dicoba lagi pada interval berikutnya; setelah dua kegagalan beruntun layar menampilkan peringatan.
- Respons 409 `lock_required` atau `locked_by_other` pada simpan: spanduk "Lock habis atau diambil orang lain" dengan tombol **Ambil lock lagi**; semua isian tetap di layar; pengguna menekan Simpan lagi sendiri setelah lock kembali. Tidak ada simpan ulang otomatis (kontrak melarang retry selain `GET`).
- Respons 503: pesan "server sibuk, coba lagi" tanpa menghilangkan isian.

## Pemulihan

- Backend yang mati di tengah transaksi: transaksi dibatalkan database; tidak ada data setengah jalan. Lock menjadi tua dan lepas sendiri dalam 15 menit.
- Kegagalan migrasi: pulihkan dari cadangan pra-migrasi (prosedur U2).

## Assumptions & Open Questions

None.
