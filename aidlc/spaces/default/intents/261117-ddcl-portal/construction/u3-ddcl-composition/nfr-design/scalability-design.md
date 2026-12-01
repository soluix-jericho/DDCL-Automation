# NFR Design — u3-ddcl-composition — Scalability

Sumber: `nfr-requirements/scalability-requirements.md` (NFR1.35, NFR4.30), `performance-requirements.md`, `rules.md` BR3.9, BR3.14, BR3.18, jawaban `nfr-design-questions.md` Q1, Q2, Q3.

## Arsitektur Skala

- Satu instance backend dan satu PostgreSQL (Docker Compose lokal); tidak ada penskalaan horizontal, load balancer, partisi, atau antrean (NFR1.35).
- Backend tanpa status di memori untuk DDCL: lock, status, dan versi sepenuhnya di database (kunci baris `FOR UPDATE`, UPDATE bersyarat, constraint unik `(familyId, versionNumber)`). Satu-satunya status di memori adalah penghitung pembatas tulis (konkurensi per proses). Bila kelak ada lebih dari satu instance, kebenaran data tetap terjaga; hanya batas 4 tulis sekaligus menjadi per instance.
- Indeks: constraint unik `(familyId, versionNumber)` (melayani pencarian per `familyId`) dan indeks `parentDdclId`; tidak ada indeks tambahan sampai test beban menunjukkan perlu.

## Ukuran Data dan Ambang Peninjauan (menanggapi R-04)

| Hal | Desain |
|---|---|
| Perkiraan tipikal | DDCL BCAS tipikal puluhan baris dengan nilai pendek; perkiraan desain sekitar 0,1 sampai 1 MB per DDCL termasuk snapshot step yang disalin per baris, sehingga 2.000 DDCL berada di kisaran satu GB atau kurang. Angka ini perkiraan, belum diukur; test beban kasus terburuk (`performance-design.md`) dan pengukuran ukuran database setelah seed memverifikasinya. |
| Batas atas teoretis | NFR2.41 mengizinkan 400 baris × 50 KB per DDCL, sehingga puluhan MB per DDCL dan puluhan GB untuk 2.000 DDCL bila semuanya sebesar itu. Ini tidak dianggap realistis untuk v1; bila kasus terburuk gagal di test beban, batas diturunkan (lihat `performance-design.md`). |
| Ambang peninjauan | Tinjau batas ukuran, indeks, dan hosting bila jumlah DDCL mendekati 2.000, pengguna serentak melebihi 20, p95 melampaui target NFR1.30–NFR1.33, atau ukuran database melampaui 5 GB. |

## Konkurensi

- Pembatas tulis U3 (4 serentak) melindungi kolam koneksi dan memutus beban sebelum badan dibaca. Dua puluh pengguna aktif menyimpan jarang serentak (tulisan berdurasi puluhan milidetik); lonjakan lebih dari 4 dijawab 503 dan layar menampilkan "server sibuk" tanpa menghilangkan isian (tanpa retry otomatis).
- Lock edit satu pemegang per DDCL mencegah dua pengguna mengedit DDCL yang sama sekaligus; pengguna lain membaca dalam mode baca.

## Assumptions & Open Questions

None.
