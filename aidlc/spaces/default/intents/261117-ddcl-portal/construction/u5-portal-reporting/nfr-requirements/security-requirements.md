# NFR Requirements — u5-portal-reporting — Security

Sumber: `requirements.md` NFR2, `phases/construction.md` ## Security, U4 `security-requirements.md` dan `rules.md` BR4.9, BR4.17, U5 `rules.md` BR5.3, BR5.8, BR5.10, BR5.11, jawaban `nfr-requirements-questions.md` Q3, Q4. Tidak ada model ancaman baru: rute ini hanya membaca dan berada di balik sesi dan role U4.

| ID | Requirement | Verifikasi |
|---|---|---|
| NFR2.60 | `GET /ddcls` wajib sesi valid dan terdaftar di `ROUTE_ROLES` dengan role minimal viewer (rute yang tidak terdaftar bernilai admin, sehingga lupa mendaftar akan menolak viewer dan editor); tanpa sesi 401, role kurang 403 | Test per role (viewer, editor, admin ditolak atau diterima sesuai tabel) dan test bahwa tanpa sesi 401 |
| NFR2.61 | Batas input: `search` maks 200 karakter, `page` bilangan bulat 1 sampai 100.000, panjang query string total maks 2 KB; `status`, `dateField`, `sortBy`, `order` hanya nilai yang diizinkan; parameter berulang atau tak dikenal diabaikan; pelanggaran 400 `validation_error` yang menyebut semua field | Test tepat di batas dan satu di atasnya untuk tiap parameter |
| NFR2.62 | Semua nilai parameter dikirim ke database sebagai parameter terikat, tidak pernah digabung ke teks kueri; karakter khusus pola pencarian (persen, garis bawah, garis miring terbalik) diperlakukan sebagai karakter biasa (BR5.3) | Test pencarian `%`, `_`, `\`, kutip, dan `'; DROP` yang mengembalikan hanya baris yang memuat teks itu |
| NFR2.63 | Respons hanya memuat field rekap pada `entities.md` (judul, status, nomor versi, nama pembuat, tanggal, jumlah dan nama step, daftar versi); tidak ada email, hash kata sandi, nilai `parameterValues`, nilai lock, atau data akun lain (BR4.17, BR5.10) | Test bentuk respons: kunci yang tidak ada pada daftar yang diizinkan menggagalkan test |
| NFR2.64 | Respons daftar membawa `Cache-Control: no-store` agar data DDCL tidak tersimpan di cache bersama atau perantara | Test header respons |
| NFR2.65 | Frontend menampilkan judul, nama pembuat, dan nama step sebagai teks biasa (tidak pernah sebagai markup HTML), dan nama yang panjang dipotong di layar tanpa mengubah data (BR5.8) | Test komponen dengan judul berisi `<script>` dan `<b>` yang tampil sebagai teks |
| NFR2.66 | Pesan galat dan log tidak memuat isi DDCL (judul, nama step, nama pembuat, nilai pencarian); data sensitif tidak masuk URL selain parameter filter yang pengguna isi sendiri | Test pesan 400 dan 500 serta isi log (lihat observabilitas) |

## Assumptions & Open Questions

None.
