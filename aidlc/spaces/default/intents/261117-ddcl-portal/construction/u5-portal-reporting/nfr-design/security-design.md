# NFR Design — u5-portal-reporting — Security

Sumber: `security-requirements.md` NFR2.60–NFR2.66, `nfr-requirements-questions.md` Q3, Q4, `nfr-design-questions.md` Q2 (A: batas 5 detik sebagai penahan pencarian mahal), U4 `security-design.md` (RoleRegistry, sesi), U5 `rules.md` BR5.3, BR5.8, BR5.10, BR5.11, BR5.15.

## Lapisan pertahanan

| Lapisan | Kontrol | Persyaratan |
|---|---|---|
| Sesi dan role | Rute `GET /ddcls` didaftarkan di `ROUTE_ROLES` (`backend/src/roles.ts`) dengan role minimal viewer; sesi diperiksa oleh hook U4 sebelum rute. Test kelengkapan role U4 gagal bila ada rute tak terdaftar, sehingga lupa mendaftar terdeteksi | NFR2.60 |
| Batas query string | Hook `onRequest` menolak URL mentah lebih dari 2 KB (2.048 karakter) dengan 400 `validation_error` sebelum parsing; batas ini di luar skema karena Fastify tidak membatasi panjang query bawaan | NFR2.61 |
| Parameter berulang | Hook `preValidation` mengurangi tiap parameter yang datang sebagai larik (`?status=a&status=b`) menjadi nilai pertamanya; parameter tak dikenal dibuang oleh skema (`additionalProperties` diabaikan, tidak ditolak) | NFR2.61 |
| Skema Fastify | Skema query per rute: `search` string maks 200, `status` enum, `dateField` enum, `dateFrom` dan `dateTo` berbentuk tanggal, `sortBy` enum, `order` enum, `page` bilangan bulat 1–100.000; semua pelanggaran dikumpulkan dan dijawab sekali sebagai 400 `validation_error` dengan `fields` (BR5.15), bentuk sama dengan U3 | NFR2.61 |
| Kueri | Semua nilai terikat sebagai parameter; pola pencarian dibentuk dengan escape tanda persen, garis bawah, dan garis miring terbalik; nama kolom urutan dipetakan dari enum tetap, tidak pernah dari teks masukan | NFR2.62 |
| Bentuk respons | Serializer respons berdaftar putih (skema respons Fastify) hanya mengeluarkan field `DdclFamilyRow`; field lain (email, hash, `parameterValues`, info lock) tidak mungkin lolos meski kueri membacanya | NFR2.63 |
| Header | `Cache-Control: no-store` pada respons daftar | NFR2.64 |
| Frontend | Judul, nama pembuat, dan nama step ditampilkan lewat teks React (tanpa `dangerouslySetInnerHTML`); pemotongan teks panjang memakai CSS dengan atribut `title` berisi teks penuh | NFR2.65 |
| Galat dan log | Pesan 400 hanya menyebut nama field dan aturan, tidak mengulang nilai pencarian; pesan 500 dan 503 generik; log lihat observability-design.md | NFR2.66 |

## Alasan memilih

| Keputusan | Alternatif | Mengapa tidak |
|---|---|---|
| Serializer berdaftar putih | Percaya pada pilihan kolom di kueri | Satu perubahan kueri di masa depan bisa membocorkan field tanpa disadari; serializer menjadikannya gagal tertutup |
| Batas 2 KB di hook | Mengandalkan batas bawaan server | Tidak ada batas bawaan yang tercatat untuk query; hook eksplisit dan teruji |
| Tanpa pembatas laju baca (Q3 A) | Pembatas laju khusus GET | Pengguna terautentikasi dan skala kecil; kueri sudah dibatasi 5 detik (reliability-design.md) |

## Ancaman yang dipertimbangkan

| Ancaman | Penahan |
|---|---|
| Injeksi lewat pencarian atau urutan | Parameter terikat dan peta kolom tetap |
| Pencarian mahal berulang (DoS ringan) | Batas 200 karakter, batas waktu pernyataan 5 detik, skala kecil, sesi wajib |
| Kebocoran data lintas peran | Semua pengguna login boleh melihat rekap (BR5.11); serializer membatasi field |
| XSS lewat judul atau nama step | Render sebagai teks (NFR2.65) |
| Data DDCL di cache perantara | `no-store` |

## Assumptions & Open Questions

None.
