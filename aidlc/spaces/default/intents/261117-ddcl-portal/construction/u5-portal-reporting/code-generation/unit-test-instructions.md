# Unit Test Instructions — u5-portal-reporting

Strategi pengujian Standard (5–8 test per komponen, unit plus integrasi pada batas utama), metodologi test-after, scope `mvp`: lantai coverage baris 80% dan eksekusi test di CI sebelum merge (`team.md` ## Testing Posture, NFR5.40).

## Kerangka dan konfigurasi

- Backend: Vitest (`backend/vitest.config.ts`), database PostgreSQL uji `ddcl_test` dibuat oleh `backend/tests/global-setup.ts`; helper `backend/tests/helpers/db.ts`, `backend/tests/helpers/ddcl.ts`, dan `backend/tests/u5/helpers.ts`.
- Frontend: Vitest + React Testing Library + jsdom (`frontend/vitest.config.ts`, `frontend/tests/setup.ts`), mock `fetch` di `frontend/tests/u5/mock.ts`.
- Tidak ada pustaka atau konfigurasi test baru.

## Cara menjalankan test Unit ini

Semua perintah dibatasi ke berkas Unit ini. Jalankan dari folder app masing-masing (database PostgreSQL harus berjalan, mis. `docker compose up -d db`, dengan `DATABASE_URL` uji seperti di CI).

```bash
# Backend: seluruh test U5
cd backend && npx vitest run tests/u5

# Backend: satu lapisan
cd backend && npx vitest run tests/u5/reportRules.test.ts
cd backend && npx vitest run tests/u5/reportRepository.test.ts
cd backend && npx vitest run tests/u5/reportApi.test.ts tests/u5/logging.test.ts tests/u5/routeRoles.test.ts tests/u5/config.test.ts
cd backend && npx vitest run tests/u5/data-model.test.ts tests/u5/migration.test.ts

# Frontend: seluruh test U5
cd frontend && npx vitest run tests/u5

# Test beban daftar (manual di Build and Test; juga ikut run mingguan load-test.yml)
cd backend && npx vitest run -c vitest.load.config.ts tests/load/report.load.test.ts
```

Regresi U1–U4 dan pengukuran lantai coverage dijalankan oleh Build and Test pada suite penuh (`cd backend && npm run test:coverage`, `cd frontend && npm run test:coverage`), bukan oleh perintah Unit di atas.

## Berkas test dan isinya

| Berkas | Isi | Perkiraan test |
|---|---|---|
| `backend/tests/u5/reportRules.test.ts` | Validasi parameter, batas, escape pola, tanggal, urutan, pengumpulan semua galat | 12 |
| `backend/tests/u5/reportRepository.test.ts` | Versi terbaru per keluarga, filter, tanggal dan zona, urutan, paging, nama step dari snapshot, pembuat kosong, jumlah pembacaan tetap, hanya baca, pandangan konsisten | 18 |
| `backend/tests/u5/reportApi.test.ts` | Bentuk respons dan daftar putih, `no-store`, 401/403/400, batas 2 KB, parameter berulang, halaman melampaui akhir, 503 dan 500 | 12 |
| `backend/tests/u5/logging.test.ts` | Baris `ddcl.list`, tanpa nilai pencarian di semua jalur, tingkat warn dan error | 6 |
| `backend/tests/u5/routeRoles.test.ts` | `GET /ddcls` viewer, kelengkapan role | 3 |
| `backend/tests/u5/config.test.ts` | `loadReportConfig`: bawaan, sah, tidak sah, batas terbalik | 6 |
| `backend/tests/u5/data-model.test.ts`, `migration.test.ts` | Dua indeks ada, tanpa drift, data tidak berubah dari keadaan U3 | 5 |
| `backend/tests/u5/logSummary.test.ts` | `scripts/log-summary.sh` dengan keluaran log contoh: hitungan, p95, kode keluar | 4 |
| `frontend/tests/u5/api.test.ts` | Parameter dan pembatalan `listDdcls` | 4 |
| `frontend/tests/u5/dashboard.test.tsx` | Tabel, keadaan, filter, urutan, paging, versi, klik baris, teks aman, debounce | 18 |
| `frontend/tests/u5/navigation.test.tsx` | Menu per role, Dashboard awal, `aria-current`, papan ketik | 5 |
| `backend/tests/load/report.load.test.ts` | NFR1.40 dan NFR1.42 pada 2.000 DDCL, 20 pengguna serentak | 1 skenario |

## Target coverage

- Lantai coverage baris 80% (scope `mvp`) berlaku untuk seluruh project dan diukur Build and Test pada suite penuh tiap app; perintah Unit di atas tidak menilainya. Ambang di konfigurasi coverage tidak boleh diturunkan agar lulus.
- Target untuk Unit ini: kode baru (`reportRules.ts`, `reportRepository.ts`, `reportRoutes.ts`, `reportEventLog.ts`, `DashboardScreen.tsx`) minimal 85% baris, dicek dengan `cd backend && npx vitest run tests/u5 --coverage --coverage.include='src/report*.ts'` dan `cd frontend && npx vitest run tests/u5 --coverage --coverage.include='src/screens/DashboardScreen.tsx'` dalam perintah tersendiri (ambang seluruh project dapat menggagalkan kode keluar tanpa ada test gagal; itu dicatat, bukan dianggap test gagal).

## Mocking dan stubbing

- Backend memakai PostgreSQL uji sungguhan untuk repositori dan API (tanpa mock database); batas waktu pernyataan diperkecil lewat konfigurasi untuk menguji 503; database mati disimulasikan dengan klien Prisma yang diarahkan ke port tertutup.
- Waktu: zona waktu diuji dengan `REPORT_TIMEZONE` berbeda dan tanggal tetap, bukan jam sistem.
- Frontend memakai mock `fetch` (`tests/u5/mock.ts`) dan timer palsu Vitest untuk debounce 300 ms; `AbortController` diamati lewat sinyal pada panggilan.

## Data uji

- Seed dibuat oleh test sendiri lewat `tests/helpers/ddcl.ts` dan helper U5 (keluarga dengan satu dan banyak versi, step yang sudah dihapus dari Library, pembuat kosong); setiap test membersihkan data yang dibuatnya.
- Test beban membuat 2.000 DDCL sendiri di `ddcl_test` dan membersihkannya di `afterAll`.
- Tidak ada data produksi atau data operasional nyata dalam test; log yang diperiksa tidak boleh memuat nilai pencarian uji (`RAHASIA123`).

## Assumptions & Open Questions

None.
