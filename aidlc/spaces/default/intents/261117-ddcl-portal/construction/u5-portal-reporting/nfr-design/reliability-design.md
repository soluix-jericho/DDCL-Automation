# NFR Design — u5-portal-reporting — Reliability

Sumber: `reliability-requirements.md` NFR3.40–NFR3.43, NFR4.41, NFR4.42, U5 `rules.md` BR5.5, BR5.9, BR5.12, `nfr-requirements-questions.md` Q2, Q5, `nfr-design-questions.md` Q1 (A: `REPEATABLE READ`) dan Q2 (A: 5 dan 6 detik, dapat dikonfigurasi), pola `ddclTx` dan pemetaan galat di `backend/src/app.ts`.

## Pandangan data konsisten (NFR3.40, NFR3.41)

Seluruh lima pembacaan daftar dijalankan di satu transaksi dengan tingkat isolasi `REPEATABLE READ` dan mode baca saja:

| Pengaturan | Nilai | Alasan |
|---|---|---|
| Isolasi | `REPEATABLE READ` (opsi `isolationLevel: RepeatableRead` pada transaksi Prisma) | Bawaan PostgreSQL `READ COMMITTED` mengambil gambaran baru tiap pernyataan, sehingga `total` dan `items` bisa berasal dari keadaan berbeda bila DDCL disimpan di sela pembacaan; `REPEATABLE READ` memberi satu gambaran untuk seluruh transaksi |
| Mode | `SET TRANSACTION READ ONLY` | Menjamin NFR3.40: transaksi tidak bisa menulis dan tidak mengambil kunci baris |
| Batas waktu pernyataan | `SET LOCAL statement_timeout = '5s'` | NFR3.42 |
| Batas transaksi Prisma | `timeout` 6 detik, `maxWait` 2 detik untuk mendapat koneksi | Di atas batas pernyataan, di bawah batas transaksi tulis 10 detik U3 |

Pembaca `REPEATABLE READ` tidak memblokir penulis dan tidak diblokir oleh mereka (MVCC), serta tidak bisa gagal karena konflik serialisasi karena hanya membaca; tidak perlu percobaan ulang.

## Pemetaan kegagalan (NFR3.42)

Penangan galat di `app.ts` kini hanya memetakan `ServiceBusyError`. Desain menambah satu galat layanan untuk daftar dan memetakannya sama:

| Kondisi | Deteksi | Respons |
|---|---|---|
| Kueri melewati 5 detik | SQLSTATE `57014` (`query_canceled`) atau galat batas waktu transaksi Prisma `P2028` | 503 `service_busy` dengan `Retry-After` (kelas `ServiceBusyError`, penyebab `report-timeout`) |
| Kolam koneksi habis | Galat kolam yang sudah dikenali `isPoolExhausted` | 503 `service_busy` |
| Database tidak terjangkau | Galat koneksi Prisma (`P1001`, `P1002`, `P1017`) | 503 `service_busy` (bukan 500, karena sementara dan aman diulang) |
| Galat tak terduga lain | Selain di atas | 500 generik, tanpa isi kueri atau data (NFR2.66) |

Pesan 503 dan 500 bersifat generik. Frontend menerjemahkan 503 dan kegagalan jaringan menjadi "Gagal memuat rekap" dengan tombol Coba lagi tanpa menghapus filter (BR5.12). Request `GET` yang idempotent boleh diulang oleh pengguna; tidak ada percobaan ulang otomatis dari server.

## Konfigurasi zona waktu (NFR3.43, NFR4.41)

- `loadReportConfig()` dipanggil saat start di samping `loadLockConfig()`: membaca `REPORT_TIMEZONE` (bawaan `Asia/Jakarta`), menolak nilai yang bukan nama zona IANA yang sah (dicek dengan `Intl.DateTimeFormat` dan juga oleh database saat kueri uji awal), dan menggagalkan start dengan pesan yang menyebut kunci `REPORT_TIMEZONE` dan bentuk yang diharapkan, mengikuti pola yang sudah ada.
- Kunci ditambahkan ke contoh env dan `docker-compose.yml`.
- Batas hari: tengah malam di `REPORT_TIMEZONE`; batas atas `dateTo` eksklusif pada tengah malam hari berikutnya sehingga akhir bulan, akhir tahun, dan tahun kabisat dihitung oleh kalender database, bukan oleh aritmetika aplikasi.

## Migrasi indeks (NFR4.42)

Migrasi Prisma U5 hanya `CREATE INDEX` untuk `createdAt` dan `status`; tidak mengubah baris atau kolom. Prosedur cadangan sebelum migrasi dari U2 tetap berlaku. Pembatalan: `DROP INDEX` tanpa kehilangan data. Indeks dibuat dalam migrasi biasa (tabel kecil, tidak perlu `CONCURRENTLY`).

## Hubungan dengan komponen lain

Dashboard tidak memakai lock, tidak menulis, dan tidak bergantung pada U6 maupun layanan ekspor; kegagalannya tidak memengaruhi rute lain (domain kegagalan di logical-components.md).

## Assumptions & Open Questions

None. Batas waktu pernyataan 5 detik dan transaksi 6 detik dikonfirmasi di `nfr-design-questions.md` Q2 (A) dan dipasang sebagai konfigurasi dengan nilai bawaan itu.
