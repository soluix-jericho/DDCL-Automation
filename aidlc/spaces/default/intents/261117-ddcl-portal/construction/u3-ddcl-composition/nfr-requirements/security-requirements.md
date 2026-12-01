# NFR Requirements — u3-ddcl-composition — Security

Sumber: `requirements.md` NFR2, U4 `security-requirements.md` (NFR2.20 sampai NFR2.33, peta role NFR2.27), `rules.md` BR3.1, BR3.4, BR3.10, BR3.16, BR3.17, `aidlc/spaces/default/memory/phases/construction.md` ## Security, jawaban `nfr-requirements-questions.md` Q1, Q2, Q4, Q5.

Autentikasi, sesi, dan role mengikuti U4 apa adanya; Unit ini tidak menambah mekanisme autentikasi baru. Penomoran U3 mulai dari NFR2.40.

## Otorisasi

| ID | Requirement |
|---|---|
| NFR2.50 | Semua rute U3 di bawah `/api/v1/ddcls` mewajibkan sesi valid (NFR2). Peta role mengikuti BR3.17 dan NFR2.27 U4: `GET` viewer, editor, atau admin; `POST`, `PATCH`, dan `DELETE` untuk lock, header, baris checklist, bundle, baris rollback, dates, submit, execute, rollback, dan versions: editor atau admin; `DELETE /ddcls/{id}`: admin saja. Setiap rute baru didaftarkan di RoleRegistry (rute tak terdaftar bernilai admin) dan test "setiap rute punya deklarasi role" (NFR5.20) mencakupnya. |
| NFR2.51 | Hak menulis ke isi DDCL tidak cukup dengan role: backend menegakkan status Draft dan lock aktif milik pemanggil di dalam transaksi (BR3.10, BR3.11). Layar yang menyembunyikan kontrol edit bukan penegakan. |

## Validasi Input dan Perlindungan Data

| ID | Requirement |
|---|---|
| NFR2.40 | Batas ukuran field header divalidasi dengan skema Fastify di batas sistem dan diulang di lapisan layanan (BR3.1): judul, Impacted System, Environment, dan Phase/Release # maksimal 200 karakter (setelah spasi ujung dibuang); Release Objective dan Technical Change maksimal 5.000 karakter. Pelanggaran dijawab 400 dengan daftar semua field yang bermasalah. Judul turunan revisi ("<judul> v<N>", BR3.14) dikecualikan dari batas 200. |
| NFR2.41 | Batas ukuran DDCL dan nilai isian: maksimal 200 baris checklist dan 200 baris rollback per DDCL; nilai satu variabel maksimal 5.000 karakter; total `parameterValues` satu baris maksimal 50 KB (diukur sebagai JSON terserialisasi); catatan rollback maksimal 500 karakter. Penambahan baris atau pemasangan bundle yang melampaui 200 baris ditolak 400 seluruhnya (tidak ada baris tersimpan sebagian). Batas ukuran badan permintaan Fastify untuk rute U3 disetel lebih besar dari 50 KB tetapi tidak lebih dari 256 KB. |
| NFR2.42 | Semua input U3 lain (id, `order`, tanggal ISO 8601, nilai enum) divalidasi dengan skema Fastify; akses database hanya lewat Prisma (kueri berparameter). Kunci `parameterValues` hanya variabel yang ada di `stepSnapshot` (BR3.4). |
| NFR2.43 | Log JSON dan catatan kesalahan tidak pernah memuat isi header, nilai isian, `parameterValues`, atau teks rollback (lihat NFR3.40); hanya id DDCL, id pengguna, dan status. Kesalahan database dijawab 500 generik tanpa detail (BR1.5 U1). |
| NFR2.44 | Data DDCL tunduk pada kontrol akses NFR2 yang sama: PostgreSQL hanya di jaringan internal Docker Compose, tanpa masking data operasional, kredensial lewat environment variable (NFR2.3 U1). |

## Pembatasan Laju

| ID | Requirement |
|---|---|
| NFR2.45 | Semua rute tulis U3 memakai pembatas laju tulis U2 (`writeLimiter`) yang sudah berlaku. Perpanjangan lock memakai rute `POST /ddcls/{id}/lock` yang sudah ada tanpa batas laju khusus: satu perpanjangan tiap 5 menit per tab terbuka jauh di bawah batas `writeLimiter`. |

## Kepatuhan

Tidak ada kebutuhan kepatuhan regulasi baru. Penghapusan DDCL (BR3.16) tidak bisa dibatalkan di v1; dibatasi untuk admin, status Draft, dan konfirmasi di layar.

## Threat Considerations

- Menulis ke DDCL yang sudah dikirim: ditolak 403 oleh backend (BR3.11), bukan hanya disembunyikan di layar.
- Menulis dengan lock yang habis atau milik orang lain: ditolak 409 di dalam transaksi yang sama dengan perubahannya (BR3.10).
- Input berukuran besar untuk membengkakkan database atau memperlambat salin revisi: dilawan batas NFR2.40 dan NFR2.41 dan batas badan permintaan.
- Kebocoran data operasional lewat log: dilawan NFR2.43.
- Penghapusan DDCL oleh peran yang salah: admin saja, ditegakkan SessionGate (BR3.17).

## Assumptions & Open Questions

None.
