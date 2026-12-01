# NFR Design — u3-ddcl-composition — Security

Sumber: `nfr-requirements/security-requirements.md` (NFR2.40–NFR2.51), U4 `nfr-design/security-design.md` (rantai SessionGate), `rules.md` BR3.1, BR3.4, BR3.10, BR3.11, BR3.16, BR3.17, `aidlc/spaces/default/memory/phases/construction.md` ## Security, jawaban `nfr-design-questions.md` Q1, Q2, Q5.

Autentikasi, sesi, cookie, Origin, dan penguncian login adalah milik U4 dan berlaku apa adanya (NFR2.20, NFR2.27, NFR2.33 U4, NFR5.20 U4 hanya dirujuk). Unit ini menambah otorisasi per rute, validasi masukan, dan penegakan status serta lock.

## Rantai Pemeriksaan Rute Tulis U3

Urutan per permintaan (gagal di langkah mana pun menghentikan rantai):

1. SessionGate U4: Origin, token, sesi (401 bila tidak sah).
2. RoleRegistry: role minimal rute (403 bila kurang; NFR2.50).
3. Pembatas tulis U3 (`onRequest`, sebelum badan dibaca; 503 bila penuh).
4. Batas badan 256 KB dan skema Fastify (400 dengan daftar field; NFR2.40–NFR2.42).
5. Transaksi `ddclTx`: kunci baris header, lalu cek **menurut rute** sebelum mengubah apa pun (NFR2.51, BR3.7, BR3.8, BR3.10, BR3.11, BR3.14, BR3.16). Rute yang mengubah isi DDCL (header, baris checklist, baris rollback, bundle) dan `submit` mensyaratkan status Draft (403 selain itu) dan lock aktif milik pemanggil (409 `lock_required` atau `locked_by_other`). Rute lain memakai syaratnya sendiri dan **tidak** mensyaratkan Draft atau lock: `execute` (status Sudah Dikirim), `rollback` (status Tereksekusi), `PATCH /dates` (status selain Draft, tanpa lock), `POST /versions` (status Sudah Dikirim, Tereksekusi, atau Di-rollback, dari versi terbaru keluarga), `DELETE /ddcls/{id}` (admin, Draft, tidak dikunci orang lain), `POST` dan `DELETE /lock` (mengelola lock itu sendiri). Tabel lengkap per rute ada di `code-generation/code-generation-plan.md`, bagian Deviasi 1.

Pemeriksaan di layar (menyembunyikan tombol, mode baca) hanya kenyamanan; penegakan selalu di langkah 2 dan 5.

## Keputusan Desain

| Topik | Desain | NFR |
|---|---|---|
| Role per rute | Setiap rute U3 didaftarkan di RoleRegistry saat dibuat (GET: viewer; tulis: editor; `DELETE /ddcls/{id}`: admin). Test kelengkapan "setiap rute punya deklarasi role" mencakup rute U3. | NFR2.50 |
| Validasi masukan | Skema Fastify per rute: judul, Impacted System, Environment, Phase/Release # ≤ 200 karakter; Release Objective dan Technical Change ≤ 5.000; nilai variabel ≤ 5.000; `parameterValues` ≤ 50 KB serialisasi; catatan rollback ≤ 500; jumlah baris ≤ 200 + 200 dicek di lapisan layanan di dalam transaksi. Judul turunan revisi dikecualikan dari batas 200. | NFR2.40, NFR2.41, NFR2.42 |
| Kueri | Hanya Prisma (berparameter); satu-satunya SQL mentah adalah `SELECT ... FOR UPDATE`, `UPDATE` posisi, dan `SET LOCAL lock_timeout` dengan nilai tetap, tanpa menyambung masukan pengguna. | NFR2.42 |
| Log tanpa isi | `DdclEventLog` memakai daftar putih field (`event`, `ddclId`, `userId`, `fromStatus`, `toStatus`, nama field untuk `dates_changed`). Tidak pernah menyebarkan badan permintaan atau objek DDCL ke log; pencatat kesalahan global tetap dengan pelindung U4 (LogRedactor). | NFR2.43 |
| Pembatas tulis | Rute tulis U3 memakai instans `writeLimiter` U3 sendiri (batas 4 sekaligus, 503). Perpanjangan lock memakai `POST /lock` tanpa batas khusus. | NFR2.45 |
| Penghapusan | `DELETE /ddcls/{id}`: admin, status Draft, tanpa lock milik orang lain, satu transaksi; layar meminta konfirmasi yang menyebut judul. | NFR2.50, NFR2.51 |
| Data dan jaringan | Tanpa perubahan: PostgreSQL hanya di jaringan internal Compose, kredensial dari environment variable, tanpa masking data operasional. | NFR2.44 |

## Pemetaan Galat

| Situasi | Jawaban |
|---|---|
| Tanpa sesi | 401 (SessionGate) |
| Role kurang | 403 (SessionGate) |
| Masukan tidak sah | 400 dengan daftar field |
| DDCL bukan Draft (tulis isi) | 403 |
| Lock tidak ada atau habis | 409 `lock_required` |
| Lock dipegang orang lain | 409 `locked_by_other` dengan nama pemegang |
| Pembatas tulis penuh atau tunggu kunci baris > 3 detik | 503 generik dengan `Retry-After` |
| Kesalahan database lain | 500 generik tanpa detail (BR1.5 U1) |

## Assumptions & Open Questions

None.
