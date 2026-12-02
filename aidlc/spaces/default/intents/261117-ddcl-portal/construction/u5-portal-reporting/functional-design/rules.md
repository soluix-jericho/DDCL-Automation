# Functional Design — u5-portal-reporting — Business Rules

## Sources

- [memory] `requirements.md` FR8, FR8.1, NFR1, NFR2; `stories.md` US5.1 (AC5.1.1, AC5.1.2) dan US5.2 (AC5.2.1, AC5.2.2); `contract-summary.md` Contract 5; U3 `rules.md` BR3.14, BR3.15; U4 `rules.md` BR4.9 (role minimal rute), BR4.16 (pembuat DDCL); `aidlc/spaces/default/memory/phases/construction.md` ## Error Handling, ## Security.
- [Q1]–[Q6] jawaban `functional-design-questions.md`: Q1 B (pilihan tanggal dibuat atau dikirim), Q2 A (filter terhadap versi terbaru), Q3 B (jumlah step dan tiga nama), Q4 A (urutan oleh pengguna, klik membuka DDCL), Q5 A (paging 25 di server), Q6 A (Dashboard menu pertama dan halaman awal; navigasi di sisi kiri).
- [assumption] Zona waktu hari untuk filter tanggal diatur konfigurasi `REPORT_TIMEZONE` dengan bawaan `Asia/Jakarta` (BR5.5); belum dikonfirmasi.

```yaml
rules:
  - id: BR5.1
    statement: Rekap menampilkan satu baris per keluarga versi, diwakili versi terbaru, dengan daftar semua versinya.
    category: policy
    applies_to: DdclFamilyRow
    trigger: GET /api/v1/ddcls
    logic: "Kelompokkan semua DdclDocument menurut familyId. Versi terbaru adalah yang versionNumber-nya tertinggi. Baris memuat dari versi terbaru: id, title, status, versionNumber, pembuat (BR5.10), createdAt, sentAt, stepCount dan stepNames (BR5.8); dan versions: semua versi keluarga naik menurut versionNumber, masing-masing id, versionNumber, title, status (BR3.15). Keluarga dengan satu versi punya versions berisi satu entri. Dihitung ulang tiap permintaan, sehingga bila versi terbaru yang masih Draft dihapus admin, baris langsung memakai versi sebelumnya"
    violation_behaviour: Tidak berlaku; ini bentuk respons.
    source: FR8, AC5.1.1, BR3.15, Q2

  - id: BR5.2
    statement: Daftar kosong dibedakan antara belum ada DDCL sama sekali dan tidak ada DDCL yang cocok dengan filter.
    category: policy
    applies_to: Dashboard
    trigger: Respons daftar dengan total 0
    logic: "IF total = 0 DAN tidak ada filter atau pencarian aktif THEN layar menampilkan pesan bahwa belum ada DDCL; IF pengguna berperan editor atau admin THEN tombol untuk membuat DDCL pertama tampil dan membuka tab Susun DDCL, IF viewer THEN pesan tampil tanpa tombol. IF total = 0 DAN ada filter atau pencarian aktif THEN layar menampilkan pesan tidak ada DDCL yang cocok dengan tombol untuk menghapus semua filter, bukan pesan belum ada DDCL. Keadaan memuat dan keadaan gagal (BR5.12) berbeda dari kedua pesan ini"
    violation_behaviour: Tidak berlaku.
    source: AC5.1.2, Q6

  - id: BR5.3
    statement: Pencarian judul mencocokkan sebagian kata tanpa membedakan huruf besar atau kecil, terhadap judul versi terbaru.
    category: validation
    applies_to: DdclListQuery
    trigger: Parameter search diisi
    logic: "Buang spasi di ujung search; IF hasilnya kosong THEN abaikan pencarian. IF lebih dari 200 karakter THEN tolak 400 validation_error. Cocok bila judul versi terbaru mengandung potongan itu tanpa membedakan huruf besar atau kecil (perbandingan huruf mengikuti satu aturan yang sama di seluruh rekap). Karakter khusus pola pencarian (persen, garis bawah, garis miring terbalik) diperlakukan sebagai karakter biasa. Judul revisi selalu berbentuk '<judul asli> vN' sehingga mencari judul asli tetap menemukan baris keluarga itu"
    violation_behaviour: 400 validation_error menyebut field search.
    source: FR8.1, AC5.2.1, Q2

  - id: BR5.4
    statement: Filter status memilih satu status dan dicocokkan dengan status versi terbaru yang tampil di baris.
    category: validation
    applies_to: DdclListQuery
    trigger: Parameter status diisi
    logic: "IF status bukan salah satu dari Draft, SudahDikirim, Tereksekusi, DiRollback THEN tolak 400 validation_error. Baris lolos hanya bila status versi terbaru sama dengan nilai itu; status versi lama tidak dihitung (Q2 A). Layar menampilkan nilainya sebagai Draft, Sudah Dikirim, Tereksekusi, Di-rollback"
    violation_behaviour: 400 validation_error menyebut field status.
    source: FR8.1, AC5.2.2, Q2

  - id: BR5.5
    statement: Filter tanggal memakai tanggal dibuat (bawaan) atau tanggal dikirim, dengan batas inklusif dan batas hari pada satu zona waktu tetap.
    category: validation
    applies_to: DdclListQuery
    trigger: Parameter dateFrom atau dateTo diisi
    logic: "dateField created memakai createdAt versi terbaru, sent memakai sentAt versi terbaru. dateFrom dan dateTo berbentuk tanggal YYYY-MM-DD yang sah; bentuk lain atau tanggal tidak ada (mis. 2026-02-30) THEN 400 validation_error. IF dateFrom setelah dateTo THEN 400 validation_error. Hari dihitung pada zona waktu REPORT_TIMEZONE (bawaan Asia/Jakarta): baris lolos bila tanggal itu jatuh pada atau setelah dateFrom dan pada atau sebelum dateTo (awal hari dateFrom sampai akhir hari dateTo). IF dateField = sent THEN baris dengan sentAt kosong tidak lolos filter tanggal manapun yang diisi, tetapi tetap tampil bila tidak ada dateFrom atau dateTo. IF dateField diisi tanpa dateFrom dan dateTo THEN tidak ada filter tanggal. Nilai dateField selain created atau sent THEN 400"
    violation_behaviour: 400 validation_error menyebut field yang bermasalah.
    source: FR8.1, Q1, Q2

  - id: BR5.6
    statement: Daftar punya urutan yang pasti; bawaan versi terbaru yang paling baru dibuat di atas, dan pengguna bisa mengurutkan lewat judul kolom.
    category: policy
    applies_to: DdclListQuery
    trigger: Parameter sortBy dan order, atau bawaan
    logic: "sortBy salah satu dari createdAt (bawaan), title, sentAt, status; order asc atau desc (bawaan desc untuk createdAt dan sentAt, asc untuk title dan status); nilai lain THEN 400. title diurutkan tanpa membedakan huruf besar atau kecil. status diurutkan menurut urutan siklus (Draft, Sudah Dikirim, Tereksekusi, Di-rollback), bukan abjad. sentAt kosong selalu di akhir, untuk asc maupun desc. Pada nilai sama dipakai pemecah seri tetap: createdAt turun lalu familyId, supaya halaman tidak menduplikasi atau melewati baris. Layar menandai kolom aktif dengan teks dan penunjuk arah (bukan warna saja)"
    violation_behaviour: 400 validation_error menyebut field sortBy atau order.
    source: FR8, Q4

  - id: BR5.7
    statement: Daftar dibagi per halaman di server, 25 keluarga per halaman, dengan jumlah total yang selalu dihitung sebelum paging.
    category: constraint
    applies_to: DdclListPage
    trigger: GET /api/v1/ddcls
    logic: "pageSize tetap 25. page bawaan 1; IF page bukan bilangan bulat >= 1 THEN 400 validation_error. total = jumlah keluarga yang lolos semua filter. IF page melebihi halaman terakhir THEN jawab 200 dengan items kosong dan total yang benar (bukan galat); layar lalu pindah ke halaman terakhir yang ada (atau tetap tampilan kosong BR5.2 bila total 0). Layar menampilkan 'Menampilkan A–B dari N' dengan A dan B nyata (mis. 26–50 dari 130), dan kontrol halaman sebelumnya/berikutnya dinonaktifkan di ujung. Mengubah filter, pencarian, atau urutan mengembalikan ke halaman 1"
    violation_behaviour: 400 validation_error menyebut field page.
    source: NFR1, FR8, Q5

  - id: BR5.8
    statement: Rekap menampilkan jumlah step dan nama tiga step pertama dari versi terbaru, diambil dari snapshot.
    category: calculation
    applies_to: DdclFamilyRow
    trigger: GET /api/v1/ddcls
    logic: "stepCount = jumlah ChecklistItem versi terbaru (baris dari bundle dan baris ganda ikut dihitung; RollbackItem tidak). stepNames = nama dari stepSnapshot tiga ChecklistItem pertama menurut order naik (kurang dari tiga bila lebih sedikit; kosong bila nol). Nama diambil dari snapshot sehingga step yang sudah dihapus dari Library tetap tampil dengan nama yang sama. Layar menampilkan '<stepCount> step' lalu daftar nama dan '+N lainnya' dengan N = stepCount - jumlah nama yang tampil, hanya bila N > 0; stepCount 0 ditampilkan 'Belum ada step'; stepCount 1 'step' tetap tanpa bentuk jamak yang berubah. Nama yang panjang dipotong di layar dengan seluruh teks tersedia lewat atribut tooltip/title; isi nama tidak diubah di data. Nama diperlakukan sebagai teks biasa, tidak pernah sebagai markup"
    violation_behaviour: Tidak berlaku.
    source: FR8, Q3

  - id: BR5.9
    statement: Rekap hanya membaca: tidak mengubah DDCL, tidak mengambil atau memperpanjang lock, dan tidak menyegarkan snapshot.
    category: constraint
    applies_to: Reporting API
    trigger: GET /api/v1/ddcls
    logic: "Endpoint daftar tidak menulis ke tabel apa pun. Membuka halaman Dashboard atau berpindah halaman tidak memanggil rute lock. Pembacaan memakai satu pandangan data yang konsisten per permintaan sehingga total, items, dan versions berasal dari keadaan yang sama (tidak setengah dari sebelum dan setengah dari sesudah penyimpanan DDCL yang berjalan bersamaan)"
    violation_behaviour: Tidak berlaku.
    source: unit-of-work.md U5 Responsibilities, components.md DdclDocument, FR10

  - id: BR5.10
    statement: Pembuat tampil sebagai nama pengguna; pembuat kosong tampil sebagai "Tidak diketahui" dan baris tidak dibuang.
    category: policy
    applies_to: DdclFamilyRow
    trigger: GET /api/v1/ddcls
    logic: "createdByName = name User pembuat versi terbaru, termasuk akun yang sudah dinonaktifkan (akun tidak dihapus, BR4.13). IF createdByUserId kosong THEN 'Tidak diketahui'. Dua pengguna bernama sama tampil dengan nama yang sama; rekap tidak menampilkan email atau data akun lain (BR4.17)"
    violation_behaviour: Tidak berlaku.
    source: AC5.1.1, FR6.3, BR4.16

  - id: BR5.11
    statement: Rekap bisa dilihat semua peran yang sudah login, termasuk viewer; tanpa sesi ditolak.
    category: authorization
    applies_to: Reporting API
    trigger: GET /api/v1/ddcls
    logic: "Rute 'GET /ddcls' terdaftar di ROUTE_ROLES dengan role minimal viewer (rute yang tidak terdaftar bernilai admin, BR4.9, sehingga lupa mendaftar membuat viewer dan editor ditolak 403). IF tidak ada sesi valid THEN 401; IF role kurang THEN 403. Tidak ada pembatasan per-DDCL: semua DDCL tampil untuk semua pengguna login (tidak ada kepemilikan per-DDCL di v1). Tombol Buat DDCL di layar hanya untuk editor dan admin, tetapi penegakan sebenarnya tetap di rute POST /ddcls"
    violation_behaviour: 401 atau 403.
    source: NFR2, BR4.9, Q6

  - id: BR5.12
    statement: Layar rekap membedakan memuat, gagal, dan kosong; hanya hasil permintaan terbaru yang dipakai; keadaan pencarian tidak hilang diam-diam.
    category: policy
    applies_to: Dashboard
    trigger: Layar Dashboard dibuka atau filter, pencarian, urutan, atau halaman berubah
    logic: "Saat memuat tampil indikator memuat (data lama tidak ditampilkan sebagai data baru). IF permintaan gagal (jaringan, 5xx) THEN tampil pesan galat yang menyebut kegagalan memuat rekap dengan tombol Coba lagi; bukan pesan kosong, dan filter yang sudah diisi tidak hilang. IF respons 401 THEN pengguna dikembalikan ke layar Login dengan alur sesi U4. Pencarian dikirim setelah pengguna berhenti mengetik 300 ms; IF beberapa permintaan berjalan bersamaan THEN hanya hasil permintaan yang paling baru dipakai (hasil lama yang tiba belakangan dibuang). Layar menampilkan waktu data terakhir dimuat dan tombol Muat ulang; data tidak diperbarui sendiri di latar belakang. Filter, pencarian, urutan, dan halaman dipertahankan selama pengguna berpindah ke tab lain atau membuka DDCL lalu kembali dalam sesi yang sama, dan dibuang saat keluar (logout)"
    violation_behaviour: Tidak berlaku.
    source: NFR1, AC5.2.1, AC5.2.2, corner-checklist (Screens and user input, Network)

  - id: BR5.13
    statement: Dashboard adalah menu pertama dan halaman awal setelah login; seluruh navigasi portal ada di sisi kiri.
    category: policy
    applies_to: Shell frontend
    trigger: Setelah login berhasil dan setiap pergantian menu
    logic: "Menu berurutan: Dashboard, Library, Susun DDCL, Unduh Excel, lalu Akun dan Audit hanya untuk admin (aturan tampil yang ada di U4 tidak berubah). Dashboard dipilih otomatis setelah login dan setelah logout lalu login ulang. Navigasi berada di panel kiri (menggantikan deretan tab di atas) untuk semua menu, bukan hanya Dashboard. Menu aktif ditandai dengan teks atau atribut aria-current dan gaya, tidak dengan warna saja; semua menu bisa dijangkau dan dipilih dengan papan ketik; panel tetap bisa dipakai pada pembesaran 200% (panel bisa digulir sendiri)"
    violation_behaviour: Tidak berlaku.
    source: Q6, AC5.1.2, BR4.9

  - id: BR5.14
    statement: Mengklik baris atau memilih versi membuka DDCL itu di tab Susun DDCL dengan aturan lock dan read-only U3 yang berlaku.
    category: policy
    applies_to: Dashboard
    trigger: Klik baris, atau pilih versi di pilihan versi
    logic: "Klik baris membuka DdclDocument versi terbaru (id baris). Pilihan versi berisi semua versions naik dari versi 1 sampai terbaru dengan versi terbaru terpilih; memilih versi membuka DdclDocument milik id itu. Membuka berarti menyetel DDCL aktif lalu berpindah ke menu Susun DDCL; Dashboard sendiri tidak mengambil lock (BR5.9). Status read-only (Sudah Dikirim dan seterusnya) dan lock oleh pengguna lain ditegakkan layar editor U3 seperti biasa. IF DDCL itu sudah dihapus admin sejak daftar dimuat THEN pembukaan mendapat 404: tampil pesan DDCL tidak ditemukan dan daftar dimuat ulang. Setiap baris dan pilihan versi bisa dijangkau dan dipicu dengan papan ketik"
    violation_behaviour: 404 ditampilkan sebagai pesan; daftar dimuat ulang.
    source: US5.1, BR3.15, Q4

  - id: BR5.15
    statement: Permintaan daftar divalidasi sekaligus dan galatnya menyebut semua field yang bermasalah, dalam bentuk galat yang sama dengan U3.
    category: validation
    applies_to: Reporting API
    trigger: GET /api/v1/ddcls dengan parameter tidak sah
    logic: "Semua pelanggaran BR5.3 sampai BR5.7 yang ada dikumpulkan lalu dijawab sekali dengan 400 validation_error dan daftar fields (nama field dan pesan), bukan berhenti di yang pertama. Tidak ada data setengah jadi yang dikembalikan"
    violation_behaviour: 400 validation_error.
    source: phases/construction.md ## Error Handling, Contract 3 (bentuk galat)

  - id: BR5.16
    statement: Daftar tetap cepat untuk skala v1 tanpa satu pencarian terpisah per baris.
    category: constraint
    applies_to: Reporting API
    trigger: GET /api/v1/ddcls
    logic: "Untuk skala NFR1 (ratusan DDCL per tahun, di bawah 20 pengguna, sampai beberapa ribu keluarga dalam umur v1) satu permintaan daftar selesai di bawah 2 detik pada jaringan lokal normal. Nama pembuat, jumlah step, tiga nama step, dan daftar versions untuk seluruh halaman diambil dengan jumlah pembacaan database yang tetap (tidak bertambah sebanding jumlah baris di halaman). Teknik indeks dan batas waktu ditetapkan di NFR Requirements dan NFR Design"
    violation_behaviour: Tidak berlaku sebagai galat; diverifikasi lewat tes kinerja di Build and Test.
    source: NFR1
```

## Ringkasan aturan

| ID | Aturan | Kategori |
|---|---|---|
| BR5.1 | Satu baris per keluarga versi, diwakili versi terbaru + daftar versi | policy |
| BR5.2 | Kosong: belum ada DDCL vs tidak ada yang cocok | policy |
| BR5.3 | Cari judul: sebagian kata, tanpa beda huruf | validation |
| BR5.4 | Filter status satu nilai terhadap versi terbaru | validation |
| BR5.5 | Filter tanggal: dibuat atau dikirim, inklusif, zona waktu tetap | validation |
| BR5.6 | Urutan bawaan dan urutan oleh pengguna, pemecah seri tetap | policy |
| BR5.7 | Paging di server 25 per halaman, total dihitung sebelum paging | constraint |
| BR5.8 | Jumlah step dan tiga nama step pertama dari snapshot | calculation |
| BR5.9 | Hanya membaca, tanpa lock | constraint |
| BR5.10 | Pembuat; kosong = Tidak diketahui | policy |
| BR5.11 | Viewer ke atas boleh melihat | authorization |
| BR5.12 | Memuat/gagal/kosong, permintaan terbaru, keadaan dipertahankan | policy |
| BR5.13 | Dashboard menu pertama, navigasi kiri | policy |
| BR5.14 | Klik baris atau versi membuka DDCL | policy |
| BR5.15 | Validasi sekaligus, bentuk galat U3 | validation |
| BR5.16 | Cepat tanpa query per baris | constraint |

## Assumptions & Open Questions

- [assumption] Zona waktu hari `REPORT_TIMEZONE` bawaan `Asia/Jakarta` (BR5.5): server menyimpan waktu dalam UTC, sehingga tanpa zona tetap filter tanggal bisa bergeser sehari bagi pengguna di Indonesia. Perlu dikonfirmasi saat persetujuan.
- [assumption] Navigasi sisi kiri berlaku untuk seluruh menu portal (BR5.13), bukan hanya Dashboard; tampilan layar sempit (ponsel) di luar cakupan v1 karena portal dipakai di jaringan lokal. Perlu dikonfirmasi.
- [assumption] Tidak ada ekspor daftar rekap (CSV/Excel) dan tidak ada ringkasan angka (kartu jumlah per status) di Dashboard v1; tidak diminta di FR8 atau US5.1 dan US5.2.
