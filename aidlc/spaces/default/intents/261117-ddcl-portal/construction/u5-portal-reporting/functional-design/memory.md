<!-- INVARIANT: examples are single-line HTML comments so a fresh template parses to total=0 (MEMORY_EMPTY). Do NOT un-comment or split across lines. t100 guards this. -->
> This file is kept up to date automatically while the stage runs.

## Interpretations
<!-- example: 2026-05-29T10:14:32Z — chose REST over GraphQL; the consuming team only needs CRUD, revisit if subscriptions land -->

- 2026-12-02T03:58:00Z — Q6 jawaban "navbar di kiri" ditafsirkan berlaku untuk seluruh menu portal, bukan hanya Dashboard (dicatat sebagai asumsi di rules.md BR5.13).
- 2026-12-02T03:58:00Z — zona waktu filter tanggal diasumsikan Asia/Jakarta lewat REPORT_TIMEZONE karena server menyimpan UTC; belum dikonfirmasi.

## Deviations
- 2026-12-02T03:58:00Z — Contract 5 diubah: respons jadi objek {items,total,page,pageSize} dan query bertambah (dateField, sortBy, order, page); belum ada consumer lama.
<!-- example: 2026-05-29T10:14:32Z — skipped the optional caching layer the stage prose suggested; the dataset is small enough that it adds risk -->

## Tradeoffs
<!-- example: 2026-05-29T10:14:32Z — picked TDD over BDD this run; the team is unit-first and the domain is well-understood -->

## Open questions
<!-- example: 2026-05-29T10:14:32Z — confirm the retention window with compliance before the next stage hardens the schema -->
