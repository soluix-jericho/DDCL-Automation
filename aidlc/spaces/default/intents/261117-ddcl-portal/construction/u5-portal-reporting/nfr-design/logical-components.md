# NFR Design — u5-portal-reporting — Logical Components

Sumber: semua artefak `nfr-design/` unit ini, `inception/domain-design/components.md` (komponen DdclDocument menyediakan data mentah rekap; agregasi di lapisan API), `tech-stack-decisions.md`, jawaban `nfr-design-questions.md` Q1–Q3. Tidak ada infrastruktur baru: semua komponen berjalan di proses backend dan frontend yang sudah ada serta PostgreSQL yang sudah ada.

## Inventaris Komponen Logis

| Komponen | Letak | Tanggung jawab | Pola NFR |
|---|---|---|---|
| ReportRoutes | Backend, `GET /api/v1/ddcls` | Skema query dan respons, hook batas 2 KB dan parameter berulang, deklarasi role viewer di RoleRegistry, header `no-store` | NFR2.60–NFR2.64 |
| ReportQuery | Backend | Satu transaksi baca `REPEATABLE READ`, baca saja, batas pernyataan 5 detik; lima pembacaan (versi terbaru + filter + urut + halaman, pembuat, jumlah step, tiga nama step, daftar versi) | NFR1.40–NFR1.42, NFR3.40–NFR3.42 |
| ReportConfig | Backend, saat start | `loadReportConfig()`: validasi `REPORT_TIMEZONE`, nilai bawaan Asia/Jakarta | NFR3.43 |
| ReportErrorMapping | Backend, penangan galat `app.ts` | Memetakan timeout kueri, kolam habis, dan database tak terjangkau ke 503; galat lain ke 500 generik | NFR3.42 |
| ReportEventLog | Backend | Log JSON berdaftar putih per permintaan daftar, query disunting pada serializer log | NFR3.44–NFR3.46 |
| ReportMigration | Migrasi Prisma | `CREATE INDEX` untuk `createdAt` dan `status` | NFR4.42 |
| LoadTest | Test di repositori | Beban 2.000 DDCL, 20 pengguna serentak, campuran filter dan urutan | NFR1.40, NFR1.44 |
| Layar Dashboard | Frontend | Tabel, filter, pencarian 300 ms dengan pembatalan, paging, keadaan memuat/gagal/kosong, teks aman | NFR1.43, NFR2.65 |
| Navigasi kiri | Frontend, shell | Panel menu per role, Dashboard pertama | BR5.13 |

## Domain Kegagalan dan Radius Dampak

| Kegagalan | Dampak | Penahan |
|---|---|---|
| PostgreSQL tidak tersedia | Dashboard menampilkan "Gagal memuat rekap" (503); rute lain juga gagal seperti biasa | ReportErrorMapping |
| Kueri daftar lambat (> 5 detik) | Satu permintaan 503; transaksi lain dan rute tulis tidak terdampak (MVCC, tanpa kunci baris) | Batas pernyataan, mode baca saja |
| `REPORT_TIMEZONE` tidak sah | Backend tidak start | ReportConfig |
| Migrasi indeks gagal | Tidak ada perubahan; pulihkan dari cadangan | ReportMigration |
| Sesi habis | 401, pengguna diarahkan ke Login | Alur sesi U4 |

## Sumber Daya Bersama

| Sumber daya | Dipakai oleh | Catatan |
|---|---|---|
| PostgreSQL | Semua komponen backend | Kolam koneksi dibagi dengan Library, DDCL, dan U4; rute daftar hanya mengambil satu koneksi per permintaan |
| Pencatat Fastify | ReportEventLog | Pelindung log U4 dan daftar putih berlaku |
| Pembatas tulis | Tidak dipakai | Rute baca tidak memakai `writeLimiter` (Q3 A) |

## Hubungan dengan Unit Lain

- U3: hanya membaca tabel DDCL, checklist, dan versi; tidak mengubah skema selain menambah dua indeks.
- U4: memakai sesi, role, dan RoleRegistry; tes kelengkapan role mencakup rute baru.
- U6: tidak ada hubungan.

## Assumptions & Open Questions

None.
