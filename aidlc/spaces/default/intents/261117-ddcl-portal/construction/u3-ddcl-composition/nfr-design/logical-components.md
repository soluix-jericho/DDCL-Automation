# NFR Design — u3-ddcl-composition — Logical Components

Sumber: semua artefak `nfr-design/` unit ini, `inception/domain-design/components.md` (komponen DdclDocument), `tech-stack-decisions.md`. Tidak ada infrastruktur baru: semua komponen berjalan di proses backend dan frontend yang sudah ada serta PostgreSQL yang sudah ada.

## Inventaris Komponen Logis

| Komponen | Letak | Tanggung jawab | Pola NFR |
|---|---|---|---|
| DdclRoutes | Backend, di bawah `/api/v1/ddcls` | Rute U3 dengan skema Fastify, batas badan 256 KB, dan deklarasi role di RoleRegistry | NFR2.40–NFR2.42, NFR2.50 |
| DdclWriteLimiter | Backend, dalam proses | Instans `createWriteLimiter()` kedua, 4 tulis sekaligus, 503 bila penuh | NFR2.45 |
| ddclTx | Backend | Pembungkus transaksi: `timeout` 10 detik, `maxWait` 5 detik, `SET LOCAL lock_timeout = '3s'`; pemetaan galat ke 403/409/503/500 | NFR3.30–NFR3.33 |
| LockService | Backend | Ambil, perpanjang, lepas lock dengan UPDATE bersyarat atomik; cek lock dalam transaksi | NFR3.31, NFR3.33 |
| LockConfig | Backend, saat start | `loadLockConfig()`: batas dan interval dari lingkungan, validasi interval < separuh batas | NFR3.34 |
| DdclService | Backend | Header, baris checklist dan rollback, bundle, penataan posisi, status, tanggal, versi, hapus; batas ukuran di lapisan layanan | NFR1.30–NFR1.32, NFR2.41, NFR3.30 |
| DdclEventLog | Backend | Log JSON seragam berdaftar putih, ditulis setelah transaksi berhasil | NFR3.40, NFR2.43 |
| DdclMigration | Migrasi Prisma | Kolom baru, isi baris lama, constraint unik dan tanggal, dalam satu transaksi; cadangan pra-migrasi U2 | NFR4.31 |
| LoadTest | Test di repositori | Beban tipikal 2.000 DDCL dan kasus terburuk 200 + 200 baris × ~50 KB | NFR1.30–NFR1.34 |
| Layar edit DDCL | Frontend | Perpanjangan lock tiap 5 menit, spanduk lock habis dengan Ambil lock lagi, pesan 503, mode baca | NFR3.32 |

## Domain Kegagalan dan Radius Dampak

| Kegagalan | Dampak | Penahan |
|---|---|---|
| PostgreSQL tidak tersedia | Seluruh API 500 (gagal tertutup) | NFR3.32 |
| Pembatas tulis U3 penuh | Tulis DDCL baru 503; baca DDCL dan Library tidak terdampak | NFR2.45 |
| Menunggu kunci baris > 3 detik | Satu permintaan 503; transaksi lain tidak terdampak | NFR3.32 |
| Transaksi melebihi 10 detik | Transaksi dibatalkan, tidak ada data tersimpan sebagian | NFR3.30 |
| Konfigurasi lock tidak sah | Backend tidak start | NFR3.34 |
| Migrasi gagal | Tidak ada perubahan; pulihkan dari cadangan | NFR4.31 |

## Sumber Daya Bersama

| Sumber daya | Dipakai oleh | Catatan |
|---|---|---|
| PostgreSQL | Semua komponen backend | Satu-satunya penyimpan status; kolam koneksi dibagi dengan Library dan U4 |
| Pembatas tulis | DdclWriteLimiter | Instans terpisah dari Library; tidak berbagi slot |
| Pencatat Fastify | DdclEventLog | Pelindung log U4 tetap berlaku |

## Hubungan dengan Unit Lain

SessionGate dan RoleRegistry U4 melindungi semua rute U3. U5 (daftar dan rekap) dan U6 (ekspor) membaca keluarga versi dan data DDCL yang dibentuk di sini (BR3.15) tanpa menulis; mereka mendaftarkan role rute sendiri. U3 tidak mengubah enum audit U4.

## Assumptions & Open Questions

None.
