# Functional Design — u5-portal-reporting — Entities

## Sources

- [memory] `components.md` (DdclDocument menyediakan data mentah untuk rekap; agregasi tampilan di lapisan API), U3 `entities.md` (`DdclDocument`: `familyId`, `versionNumber`, `status`, `createdAt`, `sentAt`, `createdByUserId`; `ChecklistItem` dengan `order` dan `stepSnapshot`), U4 `entities.md` (`User`: `name`).
- [memory] `requirements.md` FR8, FR8.1, NFR1; `stories.md` US5.1, US5.2; `contract-summary.md` Contract 5; U3 `rules.md` BR3.15 (bentuk baris per keluarga versi).
- [Q1] pilihan tanggal dibuat atau tanggal dikirim; [Q2] semua filter terhadap versi terbaru; [Q3] jumlah step dan tiga nama step pertama; [Q4] pengurutan oleh pengguna; [Q5] paging 25 keluarga per halaman.

Unit ini hanya membaca. Tidak ada tabel, kolom, atau migrasi baru: semua entitas di bawah adalah bentuk permintaan dan respons (model baca) yang dihitung dari `DdclDocument`, `ChecklistItem` (nama step dari `stepSnapshot`), dan `User` milik Unit sebelumnya.

```yaml
entities:
  - name: DdclListQuery
    description: >
      Parameter permintaan daftar rekap (`GET /api/v1/ddcls`). Bukan entitas
      tersimpan. Semua parameter opsional.
    attributes:
      - name: search
        type: string
        required: false
        max: 200
        note: Potongan judul; spasi ujung dibuang; kosong berarti tanpa pencarian (BR5.3).
      - name: status
        type: enum
        required: false
        allowed_values: [Draft, SudahDikirim, Tereksekusi, DiRollback]
        note: Satu nilai; dicocokkan dengan status versi terbaru (BR5.4).
      - name: dateField
        type: enum
        required: false
        allowed_values: [created, sent]
        default: created
        note: Tanggal yang dipakai dateFrom/dateTo (Q1, BR5.5).
      - name: dateFrom
        type: date
        required: false
        note: Batas awal inklusif, bentuk YYYY-MM-DD.
      - name: dateTo
        type: date
        required: false
        note: Batas akhir inklusif, bentuk YYYY-MM-DD.
      - name: sortBy
        type: enum
        required: false
        allowed_values: [createdAt, title, sentAt, status]
        default: createdAt
      - name: order
        type: enum
        required: false
        allowed_values: [asc, desc]
        default: "desc untuk createdAt dan sentAt; asc untuk title dan status"
      - name: page
        type: integer
        required: false
        default: 1
        min: 1
        note: Ukuran halaman tetap 25 (BR5.7); klien tidak mengubahnya.
    constraints:
      - dateFrom tidak boleh setelah dateTo bila keduanya ada.
      - Parameter tak dikenal diabaikan (consumer dan provider boleh berbeda versi, Contract Ownership Rules).

  - name: DdclFamilyRow
    description: >
      Satu baris rekap: satu keluarga versi (satu DDCL asli beserta revisinya),
      diwakili oleh versi terbaru (versionNumber tertinggi) dan daftar semua
      versinya. Dihitung saat permintaan; tidak disimpan.
    attributes:
      - name: familyId
        type: string
        required: true
        unique: true
        references: DdclDocument
        note: Kunci baris; id DDCL versi 1.
      - name: id
        type: string
        required: true
        references: DdclDocument
        note: id versi terbaru; yang dibuka saat baris diklik (BR5.14).
      - name: title
        type: string
        required: true
        note: Judul versi terbaru (untuk v2 dan seterusnya sudah berbentuk "<judul asli> vN", BR3.14).
      - name: status
        type: enum
        required: true
        allowed_values: [Draft, SudahDikirim, Tereksekusi, DiRollback]
        note: Status versi terbaru.
      - name: versionNumber
        type: integer
        required: true
        note: Nomor versi terbaru.
      - name: createdByName
        type: string
        required: true
        default: Tidak diketahui
        note: Nama pengguna pembuat versi terbaru; "Tidak diketahui" bila pembuat kosong (BR5.10).
      - name: createdAt
        type: datetime
        required: true
        note: Tanggal dibuat versi terbaru.
      - name: sentAt
        type: datetime
        required: false
        note: Tanggal dikirim versi terbaru; kosong bila belum dikirim.
      - name: stepCount
        type: integer
        required: true
        min: 0
        note: Jumlah baris checklist versi terbaru (BR5.8).
      - name: stepNames
        type: list<string>
        required: true
        max_items: 3
        note: Nama dari tiga baris checklist pertama menurut urutan, diambil dari stepSnapshot (BR5.8).
      - name: versions
        type: list<VersionRef>
        required: true
        note: Semua versi keluarga, naik menurut versionNumber, minimal satu (BR3.15, BR5.1).
    relationships:
      - target: DdclDocument
        cardinality: "satu baris mewakili 1..N DdclDocument (satu keluarga)"
        direction: DdclFamilyRow -> DdclDocument (baca saja)
      - target: VersionRef
        cardinality: "1..N"
        direction: DdclFamilyRow -> VersionRef

  - name: VersionRef
    description: Ringkasan satu versi untuk pilihan versi pada baris (BR3.15).
    attributes:
      - name: id
        type: string
        required: true
        references: DdclDocument
      - name: versionNumber
        type: integer
        required: true
        min: 1
      - name: title
        type: string
        required: true
      - name: status
        type: enum
        required: true
        allowed_values: [Draft, SudahDikirim, Tereksekusi, DiRollback]

  - name: DdclListPage
    description: Respons daftar rekap satu halaman.
    attributes:
      - name: items
        type: list<DdclFamilyRow>
        required: true
        max_items: 25
        note: Kosong bila tidak ada yang cocok atau halaman di luar jangkauan.
      - name: total
        type: integer
        required: true
        min: 0
        note: Jumlah keluarga yang cocok dengan filter, sebelum paging; dasar teks "Menampilkan 1–25 dari N".
      - name: page
        type: integer
        required: true
        min: 1
      - name: pageSize
        type: integer
        required: true
        default: 25
```

## Ringkasan

| Entitas | Jenis | Isi |
|---|---|---|
| DdclListQuery | permintaan | search, status, dateField, dateFrom, dateTo, sortBy, order, page |
| DdclFamilyRow | baris respons | versi terbaru satu keluarga + jumlah dan tiga nama step pertama + daftar versi |
| VersionRef | bagian baris | id, versionNumber, title, status satu versi |
| DdclListPage | respons | items (maksimal 25), total, page, pageSize |

Tidak ada perubahan skema database. Nama step di rekap selalu dari `stepSnapshot` sehingga step yang sudah dihapus dari Library tetap tampil (konsisten dengan FR2.4).

## Assumptions & Open Questions

- [assumption] Nilai `pageSize` tetap 25 dan tidak bisa diubah klien (Q5 menyebut 25 per halaman, bukan pilihan ukuran halaman). Belum dikonfirmasi lebih lanjut.
- [assumption] `stepCount` menghitung baris checklist (termasuk baris dari bundle dan baris ganda untuk step yang sama), bukan step unik dan bukan baris rollback. Belum dikonfirmasi.
