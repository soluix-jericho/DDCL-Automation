# Functional Design — u5-portal-reporting — Functional Spec

## Sources

- [memory] `unit-of-work.md` U5, `unit-of-work-story-map.md` (US5.1, US5.2), `stories.md` (AC5.1.1, AC5.1.2, AC5.2.1, AC5.2.2), `requirements.md` (FR8, FR8.1, NFR1, NFR2), `components.md`, `contract-summary.md` (Contract 5, Contract 3), U3 `rules.md` BR3.14–BR3.15, U4 `rules.md` BR4.9.
- [Q1]–[Q6] jawaban `functional-design-questions.md`; `entities.md` dan `rules.md` unit ini.

Unit ini mengimplementasikan **US5.1** dan **US5.2**. Dokumen ini adalah sumber kebenaran untuk alur kerja dan perilaku layar; diagram ER dan ringkasan aturan di bawah adalah tampilan turunan (sumber kebenaran: `entities.md` dan `rules.md`).

## Ruang lingkup dan deviasi

- Dalam scope: endpoint `GET /api/v1/ddcls` (baca saja), layar Dashboard dengan filter, pencarian, urutan, dan paging, dan perubahan shell frontend: Dashboard sebagai menu pertama dan navigasi seluruh portal dipindah ke panel kiri (Q6).
- Di luar scope: mengubah data DDCL, lock, ekspor daftar rekap, kartu ringkasan angka, tampilan layar sempit, kepemilikan per-DDCL.
- **Perubahan terhadap kontrak untuk Code Generation:** Contract 5 menambah query `dateField`, `sortBy`, `order`, `page`; respons menjadi objek `{ items, total, page, pageSize }` (bukan larik polos) dengan `items` berisi baris keluarga versi (BR3.15, entities.md); galat `400 validation_error`, `401`, `403` ditambahkan. Karena belum ada consumer yang memakai bentuk lama, tidak perlu versi URL baru. `contract-summary.md` diperbarui saat Code Generation seperti U2 sampai U4.
- **Perubahan peran:** `GET /ddcls` didaftarkan di `ROUTE_ROLES` sebagai viewer (BR5.11).
- **Dampak ke Unit lain:** navigasi kiri mengubah `App.tsx` yang sama dengan U1–U4; tes frontend yang menarget `tab-<id>` perlu tetap lolos (id uji menu dipertahankan).

## Diagram ER (turunan dari entities.md)

```mermaid
erDiagram
    DdclFamilyRow ||--|{ VersionRef : memuat
    DdclFamilyRow }o--|| DdclDocument : mewakili_versi_terbaru
    DdclListPage ||--o{ DdclFamilyRow : berisi
    DdclListPage {
        int total
        int page
        int pageSize
    }
    DdclFamilyRow {
        string familyId
        string id
        string title
        enum status
        int versionNumber
        string createdByName
        datetime createdAt
        datetime sentAt
        int stepCount
        list stepNames
    }
    VersionRef {
        string id
        int versionNumber
        string title
        enum status
    }
```

## Ringkasan aturan (turunan dari rules.md)

| Topik | Aturan | Ringkas |
|---|---|---|
| Baris | BR5.1, BR5.10 | satu per keluarga; versi terbaru; pembuat atau "Tidak diketahui" |
| Filter | BR5.3, BR5.4, BR5.5 | judul sebagian kata; satu status; tanggal dibuat/dikirim inklusif |
| Urutan, halaman | BR5.6, BR5.7 | bawaan terbaru di atas; 25 per halaman; total sebelum paging |
| Step | BR5.8 | jumlah dan tiga nama pertama dari snapshot |
| Layar | BR5.2, BR5.12, BR5.13, BR5.14 | kosong/gagal/memuat; navigasi kiri; klik membuka DDCL |
| Akses, kinerja | BR5.9, BR5.11, BR5.15, BR5.16 | hanya baca; viewer ke atas; validasi sekaligus; <2 detik |

## Alur kerja

### W1. Membuka Dashboard (US5.1; BR5.1, BR5.2, BR5.13)

1. Setelah login berhasil, portal memilih menu Dashboard (menu pertama di panel kiri).
2. Layar mengirim `GET /api/v1/ddcls` tanpa filter (halaman 1, urutan bawaan) dan menampilkan indikator memuat.
3. Respons berisi `items` (maksimal 25 baris), `total`, `page`, `pageSize`.
4. Bila `total` 0 tanpa filter: tampil pesan belum ada DDCL; editor dan admin melihat tombol "Buat DDCL pertama" yang membuka menu Susun DDCL, viewer hanya pesan (AC5.1.2).
5. Bila ada baris: tabel menampilkan Judul (dengan pilihan versi), Pembuat, Tanggal dibuat, Tanggal dikirim ("—" bila kosong), Status, dan Step (jumlah dan nama, BR5.8) (AC5.1.1). Di bawahnya "Menampilkan A–B dari N" dan kontrol halaman. Waktu data dimuat dan tombol Muat ulang ada di atas tabel.

### W2. Mencari dan memfilter (US5.2; BR5.3–BR5.5, BR5.7, BR5.12)

1. Pengguna mengetik di kolom Cari judul, memilih status, memilih "Tanggal dibuat" atau "Tanggal dikirim", dan mengisi Dari tanggal dan Sampai tanggal.
2. Setiap perubahan filter mengembalikan ke halaman 1. Pencarian dikirim 300 ms setelah berhenti mengetik; filter status dan tanggal dikirim langsung.
3. Layar mengirim `GET /api/v1/ddcls` dengan parameter yang terisi; hanya hasil permintaan terakhir dipakai.
4. Daftar menampilkan keluarga yang versi terbarunya cocok dengan semua filter sekaligus (AC5.2.1, AC5.2.2). Total ikut berubah.
5. Bila tidak ada yang cocok: pesan tidak ada DDCL yang cocok dengan tombol "Hapus semua filter", berbeda dari pesan belum ada DDCL.
6. Bila server menjawab 400 (mis. Dari tanggal setelah Sampai tanggal): layar menampilkan pesan pada field yang disebut dan mempertahankan semua isian; data lama tetap tampil.

### W3. Mengurutkan dan berpindah halaman (BR5.6, BR5.7)

1. Mengklik judul kolom Judul, Tanggal dibuat, Tanggal dikirim, atau Status mengurutkan dengan kolom itu; klik lagi membalik arah. Kolom aktif ditandai dengan teks/panah dan `aria-sort`.
2. Pengurutan kembali ke halaman 1. Tombol Sebelumnya/Berikutnya berpindah halaman dan dinonaktifkan di ujung.
3. Bila halaman yang diminta sudah melampaui total (mis. DDCL dihapus sejak dimuat), respons `items` kosong; layar otomatis meminta halaman terakhir yang ada.

### W4. Membuka DDCL dari rekap (BR5.14)

1. Mengklik baris (atau menekan Enter pada baris yang difokus) membuka versi terbaru; memilih versi dari pilihan versi membuka versi itu.
2. Layar menyetel DDCL aktif dan pindah ke menu Susun DDCL; editor U3 menangani lock dan read-only seperti biasa. Dashboard tidak mengambil lock.
3. Bila DDCL sudah dihapus sejak daftar dimuat: pesan "DDCL tidak ditemukan" dan daftar dimuat ulang.
4. Kembali ke Dashboard mempertahankan filter, pencarian, urutan, dan halaman terakhir; daftar dimuat ulang agar status terbaru tampil.

### W5. Gagal memuat dan sesi habis (BR5.12)

1. Jaringan atau server gagal: pesan "Gagal memuat rekap" dengan tombol Coba lagi; isian filter tetap.
2. Sesi habis (401): pengguna dikembalikan ke layar Login (alur U4); setelah login ulang Dashboard dibuka dengan keadaan kosong (filter dibuang saat logout).

### W6. Penyelesaian di backend per permintaan (BR5.1–BR5.11, BR5.15, BR5.16)

1. Sesi dan role diperiksa seperti semua rute (viewer cukup); tidak ada sesi: 401; role kurang: 403.
2. Parameter divalidasi sekaligus (BR5.15); pelanggaran apa pun: 400 `validation_error` dengan semua field.
3. Dalam satu pandangan data yang konsisten (BR5.9): tentukan versi terbaru tiap keluarga, terapkan filter judul/status/tanggal pada versi terbaru, hitung `total`, urutkan dengan pemecah seri tetap, ambil halaman yang diminta.
4. Untuk halaman itu, ambil nama pembuat, `stepCount`, tiga nama step pertama, dan `versions` dengan jumlah pembacaan tetap (BR5.16).
5. Jawab 200 dengan `{ items, total, page, pageSize }`. Tidak ada penulisan dan tidak ada lock.

## Layar Dashboard (rangkuman perilaku)

| Elemen | Perilaku |
|---|---|
| Panel navigasi kiri | Dashboard, Library, Susun DDCL, Unduh Excel, Akun*, Audit* (*admin); menu aktif ditandai teks dan `aria-current`; bisa digulir sendiri |
| Kolom Cari | Cari judul sebagian kata; kirim 300 ms setelah berhenti mengetik |
| Pilihan Status | Semua status, Draft, Sudah Dikirim, Tereksekusi, Di-rollback |
| Pilihan tanggal | "Tanggal dibuat" (bawaan) atau "Tanggal dikirim"; Dari/Sampai tanggal |
| Tabel | Judul + pilihan versi, Pembuat, Tanggal dibuat, Tanggal dikirim, Status, Step; baris bisa difokus dan dibuka dengan papan ketik |
| Status | Selalu tampil sebagai teks (bukan warna saja) |
| Bawah tabel | "Menampilkan A–B dari N", Sebelumnya/Berikutnya |
| Atas tabel | Waktu dimuat, Muat ulang |
| Keadaan | memuat, gagal (Coba lagi), belum ada DDCL, tidak ada yang cocok |

## Mesin status layar

| Dari | Peristiwa | Ke |
|---|---|---|
| memuat | respons dengan baris | tampil daftar |
| memuat | respons `total` 0 tanpa filter | belum ada DDCL |
| memuat | respons `total` 0 dengan filter | tidak ada yang cocok |
| memuat | gagal | gagal memuat |
| gagal memuat | Coba lagi | memuat |
| tampil daftar / kosong | filter, cari, urutan, halaman berubah, Muat ulang | memuat |
| tampil daftar | klik baris atau versi | editor Susun DDCL |
| editor Susun DDCL | kembali ke Dashboard | memuat (dengan keadaan filter terakhir) |

## Cakupan story

| Story | Kriteria | Dipenuhi oleh |
|---|---|---|
| US5.1 | AC5.1.1 | W1, BR5.1, BR5.8, BR5.10 |
| US5.1 | AC5.1.2 | W1 langkah 4, BR5.2 |
| US5.2 | AC5.2.1 | W2, BR5.3 |
| US5.2 | AC5.2.2 | W2, BR5.4 |

## Assumptions & Open Questions

- [assumption] Zona waktu `REPORT_TIMEZONE` bawaan `Asia/Jakarta` untuk batas hari filter tanggal (BR5.5); perlu dikonfirmasi saat persetujuan.
- [assumption] Navigasi sisi kiri untuk seluruh menu portal dan tanpa dukungan layar sempit (BR5.13); perlu dikonfirmasi saat persetujuan.
- [assumption] Tidak ada ekspor daftar dan tidak ada kartu ringkasan jumlah per status di v1.
- Open Question: pembaruan Contract 5 (bentuk respons objek dengan `items`, `total`, `page`, `pageSize`) dikerjakan saat Code Generation; tidak ada artefak Inception yang perlu disetujui ulang karena belum ada consumer bentuk lama.
