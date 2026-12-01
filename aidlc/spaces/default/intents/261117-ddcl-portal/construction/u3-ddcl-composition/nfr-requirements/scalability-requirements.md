# NFR Requirements — u3-ddcl-composition — Scalability

Sumber: `requirements.md` NFR1 dan NFR4, `rules.md` BR3.9, BR3.14, BR3.18, jawaban `nfr-requirements-questions.md` Q2, Q3.

## Proyeksi Beban

| ID | Requirement |
|---|---|
| NFR1.35 | Skala v1 yang dirancang: sampai 2.000 DDCL (termasuk semua versi), sampai 20 pengguna serentak, satu pemegang lock per DDCL. Ratusan DDCL per tahun (NFR1) menjadikan angka ini batas atas yang konservatif. |
| NFR4.30 | Batas atas data: 2.000 DDCL × (200 baris checklist + 200 baris rollback) = sampai 800.000 baris item dalam kasus terburuk teoretis; DDCL BCAS tipikal puluhan baris, sehingga data nyata jauh di bawahnya. Tidak ada penghapusan otomatis (NFR4); hanya admin yang menghapus Draft (BR3.16). |

## Strategi Skala

- Satu instance backend dan satu database PostgreSQL (v1 lokal, Docker Compose); tidak ada penskalaan horizontal.
- Konkurensi diatur database, bukan memori proses: kunci baris `FOR UPDATE` dan UPDATE bersyarat (BR3.8, BR3.9, BR3.10), constraint unik `(familyId, versionNumber)` (BR3.14, BR3.18). Dengan begitu perilaku benar walau nanti ada lebih dari satu instance.
- Indeks: constraint unik `(familyId, versionNumber)` (melayani pencarian per `familyId`) dan indeks `parentDdclId`; tidak ada indeks tambahan sampai test beban (NFR1.30 sampai NFR1.33) menunjukkan perlu.
- Lock kedaluwarsa tidak memerlukan tugas latar belakang: dianggap lepas saat dibaca atau diambil (BR3.9).

## Pemicu Peninjauan

Bila data mendekati 2.000 DDCL atau pengguna serentak melampaui 20, atau p95 melampaui target NFR1.30 sampai NFR1.33, tinjau indeks dan pertimbangkan hosting di luar Docker Compose lokal (keputusan terpisah, lihat `team.md` ## Deployment).

## Assumptions & Open Questions

None.
