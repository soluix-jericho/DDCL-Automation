import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPrisma, testDatabaseUrl, truncateAll } from '../helpers/db';
import { createRepository } from '../../src/repository';
import { parseListQuery } from '../../src/reportRules';
import { makeUser } from '../u4/helpers';
import { seedFamily, StatusName } from './helpers';

let prisma: PrismaClient;
const reports = (timezone = 'Asia/Jakarta') => ({ timezone, statementTimeoutMs: 5000, txTimeoutMs: 6000 });
const repoFor = (p: PrismaClient, timezone?: string) => createRepository(p, { report: reports(timezone) });
const list = (q: Record<string, string> = {}, repo = repoFor(prisma)) => repo.listDdcls(parseListQuery(q));
const titles = async (q: Record<string, string> = {}, tz?: string) =>
  (await list(q, repoFor(prisma, tz))).items.map((i) => i.title);

beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
});

describe('one row per version family (BR5.1)', () => {
  it('returns a single-version family with one entry in versions', async () => {
    const [id] = await seedFamily(prisma, { title: 'Satu' });
    const page = await list();
    expect(page).toMatchObject({ total: 1, page: 1, pageSize: 25 });
    expect(page.items[0]).toMatchObject({ id, familyId: id, title: 'Satu', status: 'Draft', versionNumber: 1 });
    expect(page.items[0]!.versions).toEqual([{ id, versionNumber: 1, title: 'Satu', status: 'Draft' }]);
  });

  it('represents a family by its newest version and lists every version ascending', async () => {
    const [v1, v2, v3] = await seedFamily(prisma, {
      title: 'Rilis',
      versions: [{ status: 'SudahDikirim' }, { status: 'SudahDikirim', createdAt: '2026-11-02T03:00:00Z' }, { createdAt: '2026-11-03T03:00:00Z' }],
    });
    const page = await list();
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({ id: v3, familyId: v1, versionNumber: 3, title: 'Rilis v3', status: 'Draft', sentAt: null });
    expect(page.items[0]!.versions.map((v) => [v.id, v.versionNumber, v.status])).toEqual([
      [v1, 1, 'Sudah Dikirim'],
      [v2, 2, 'Sudah Dikirim'],
      [v3, 3, 'Draft'],
    ]);
  });

  it('falls back to the previous version when the newest Draft is deleted', async () => {
    const [v1, v2] = await seedFamily(prisma, { title: 'X', versions: [{ status: 'SudahDikirim' }, {}] });
    expect((await list()).items[0]!.id).toBe(v2);
    await prisma.ddclDocument.delete({ where: { id: v2 } });
    const row = (await list()).items[0]!;
    expect(row).toMatchObject({ id: v1, versionNumber: 1, status: 'Sudah Dikirim' });
    expect(row.versions).toHaveLength(1);
  });

  it('returns an empty first page with total 0 when there is no DDCL', async () => {
    expect(await list()).toEqual({ items: [], total: 0, page: 1, pageSize: 25 });
  });
});

describe('status filter applies to the newest version only (BR5.4)', () => {
  it('v1 Sudah Dikirim + v2 Draft is found as Draft, not as SudahDikirim', async () => {
    await seedFamily(prisma, { title: 'F', versions: [{ status: 'SudahDikirim' }, { createdAt: '2026-11-02T03:00:00Z' }] });
    expect((await list({ status: 'SudahDikirim' })).total).toBe(0);
    expect((await list({ status: 'Draft' })).total).toBe(1);
  });

  it('matches each of the four statuses', async () => {
    for (const s of ['Draft', 'SudahDikirim', 'Tereksekusi', 'DiRollback'] as StatusName[]) {
      await seedFamily(prisma, { title: s, versions: [{ status: s }] });
    }
    for (const s of ['Draft', 'SudahDikirim', 'Tereksekusi', 'DiRollback']) expect(await titles({ status: s }), s).toEqual([s]);
  });
});

describe('date filters (BR5.5, NFR4.41)', () => {
  const at = (iso: string, title: string, extra: object = {}) => seedFamily(prisma, { title, versions: [{ createdAt: iso, ...extra }] });

  it('uses midnight of the configured zone: 17:00Z is already the next day in Asia/Jakarta', async () => {
    await at('2026-11-01T16:59:59Z', 'jkt-1-malam');
    await at('2026-11-01T17:00:00Z', 'jkt-2-awal');
    expect(await titles({ dateFrom: '2026-11-02', dateTo: '2026-11-02' })).toEqual(['jkt-2-awal']);
    expect(await titles({ dateFrom: '2026-11-01', dateTo: '2026-11-01' })).toEqual(['jkt-1-malam']);
  });

  it('follows REPORT_TIMEZONE: in UTC the same instants fall on other days', async () => {
    await at('2026-11-01T16:59:59Z', 'a');
    await at('2026-11-01T17:00:00Z', 'b');
    expect((await titles({ dateFrom: '2026-11-01', dateTo: '2026-11-01', sortBy: 'title' }, 'UTC'))).toEqual(['a', 'b']);
  });

  it('includes both ends (from-day start to to-day end)', async () => {
    await at('2026-10-31T17:00:00Z', 'start');
    await at('2026-11-02T16:59:59Z', 'end');
    await at('2026-11-02T17:00:00Z', 'after');
    await at('2026-10-31T16:59:59Z', 'before');
    expect((await titles({ dateFrom: '2026-11-01', dateTo: '2026-11-02', sortBy: 'title' }))).toEqual(['end', 'start']);
  });

  it('handles end of month, end of year and a leap day', async () => {
    await at('2026-11-30T16:59:59Z', 'nov30');
    await at('2026-11-30T17:00:00Z', 'dec1');
    await at('2026-12-31T16:59:59Z', 'dec31');
    await at('2026-12-31T17:00:00Z', 'jan1');
    await at('2028-02-29T10:00:00Z', 'leap');
    await at('2028-02-29T17:00:00Z', 'mar1');
    expect(await titles({ dateFrom: '2026-11-30', dateTo: '2026-11-30' })).toEqual(['nov30']);
    expect(await titles({ dateFrom: '2026-12-31', dateTo: '2026-12-31' })).toEqual(['dec31']);
    expect(await titles({ dateFrom: '2027-01-01', dateTo: '2027-01-01' })).toEqual(['jan1']);
    expect(await titles({ dateFrom: '2028-02-29', dateTo: '2028-02-29' })).toEqual(['leap']);
    expect(await titles({ dateFrom: '2028-03-01', dateTo: '2028-03-01' })).toEqual(['mar1']);
  });

  it('works with only dateFrom or only dateTo', async () => {
    await at('2026-11-01T03:00:00Z', 'early');
    await at('2026-11-20T03:00:00Z', 'late');
    expect(await titles({ dateFrom: '2026-11-10' })).toEqual(['late']);
    expect(await titles({ dateTo: '2026-11-10' })).toEqual(['early']);
  });

  it('filters by sentAt with dateField=sent; a Draft (no sentAt) never matches a date filter but still shows without one', async () => {
    await at('2026-11-01T03:00:00Z', 'sent', { status: 'SudahDikirim', sentAt: '2026-11-05T03:00:00Z' });
    await at('2026-11-01T03:00:00Z', 'draft');
    expect(await titles({ dateField: 'sent', dateFrom: '2026-11-05', dateTo: '2026-11-05' })).toEqual(['sent']);
    expect(await titles({ dateField: 'sent', dateFrom: '2026-11-06' })).toEqual([]);
    expect(await titles({ dateField: 'sent', dateTo: '2026-12-31' })).toEqual(['sent']);
    expect((await titles({ dateField: 'sent', sortBy: 'title' }))).toEqual(['draft', 'sent']);
  });

  it('judges the newest version, not an older one', async () => {
    await seedFamily(prisma, { title: 'F', versions: [{ createdAt: '2026-11-01T03:00:00Z' }, { createdAt: '2026-11-20T03:00:00Z' }] });
    expect(await titles({ dateFrom: '2026-11-01', dateTo: '2026-11-05' })).toEqual([]);
    expect(await titles({ dateFrom: '2026-11-20', dateTo: '2026-11-20' })).toEqual(['F v2']);
  });
});

describe('search (BR5.3)', () => {
  beforeEach(async () => {
    for (const title of ['Rilis 50% naik', 'Rilis 50x', 'A_B', 'AxB', 'A\\B', 'Hotfix CES']) await seedFamily(prisma, { title });
  });

  it('matches a part of the title without regard to case', async () => {
    expect(await titles({ search: 'hOtFiX' })).toEqual(['Hotfix CES']);
    expect((await titles({ search: 'rilis', sortBy: 'title' })).sort()).toEqual(['Rilis 50x', 'Rilis 50% naik'].sort());
  });

  it('treats percent, underscore and backslash as plain characters', async () => {
    expect(await titles({ search: '50%' })).toEqual(['Rilis 50% naik']);
    expect(await titles({ search: 'A_B' })).toEqual(['A_B']);
    expect(await titles({ search: 'A\\B' })).toEqual(['A\\B']);
    expect(await titles({ search: '%' })).toEqual(['Rilis 50% naik']);
    expect((await list({ search: '_' })).total).toBe(1);
  });

  it('matches the newest version title only, and finds a revision by the original title', async () => {
    await seedFamily(prisma, { title: 'Awal', versions: [{ title: 'LamaJudul' }, { title: 'BaruJudul' }] });
    await seedFamily(prisma, { title: 'Foo', versions: [{}, {}] });
    expect(await titles({ search: 'Lama' })).toEqual([]);
    expect(await titles({ search: 'BaruJudul' })).toEqual(['BaruJudul']);
    expect(await titles({ search: 'Foo' })).toEqual(['Foo v2']);
  });

  it('combines search, status and date', async () => {
    await seedFamily(prisma, { title: 'Hotfix lain', versions: [{ status: 'SudahDikirim' }] });
    expect(await titles({ search: 'hotfix', status: 'Draft' })).toEqual(['Hotfix CES']);
    expect(await titles({ search: 'hotfix', status: 'Draft', dateFrom: '2030-01-01' })).toEqual([]);
  });
});

describe('ordering (BR5.6)', () => {
  it('sorts by title without regard to case', async () => {
    for (const t of ['banana', 'Apple', 'cherry']) await seedFamily(prisma, { title: t });
    expect(await titles({ sortBy: 'title' })).toEqual(['Apple', 'banana', 'cherry']);
    expect(await titles({ sortBy: 'title', order: 'desc' })).toEqual(['cherry', 'banana', 'Apple']);
  });

  it('sorts by createdAt, newest first by default', async () => {
    await seedFamily(prisma, { title: 'old', versions: [{ createdAt: '2026-10-01T00:00:00Z' }] });
    await seedFamily(prisma, { title: 'new', versions: [{ createdAt: '2026-11-01T00:00:00Z' }] });
    expect(await titles()).toEqual(['new', 'old']);
    expect(await titles({ sortBy: 'createdAt', order: 'asc' })).toEqual(['old', 'new']);
  });

  it('sorts status by the lifecycle, not the alphabet', async () => {
    for (const s of ['Tereksekusi', 'Draft', 'DiRollback', 'SudahDikirim'] as StatusName[]) await seedFamily(prisma, { title: s, versions: [{ status: s }] });
    expect(await titles({ sortBy: 'status' })).toEqual(['Draft', 'SudahDikirim', 'Tereksekusi', 'DiRollback']);
    expect(await titles({ sortBy: 'status', order: 'desc' })).toEqual(['DiRollback', 'Tereksekusi', 'SudahDikirim', 'Draft']);
  });

  it('puts an empty sentAt last for both directions', async () => {
    await seedFamily(prisma, { title: 'draft' });
    await seedFamily(prisma, { title: 's1', versions: [{ status: 'SudahDikirim', sentAt: '2026-11-05T00:00:00Z' }] });
    await seedFamily(prisma, { title: 's2', versions: [{ status: 'SudahDikirim', sentAt: '2026-11-06T00:00:00Z' }] });
    expect(await titles({ sortBy: 'sentAt', order: 'asc' })).toEqual(['s1', 's2', 'draft']);
    expect(await titles({ sortBy: 'sentAt', order: 'desc' })).toEqual(['s2', 's1', 'draft']);
  });

  it('breaks ties by createdAt descending then familyId, in every direction, so pages do not repeat', async () => {
    for (const id of ['fam-c', 'fam-a', 'fam-b']) await seedFamily(prisma, { familyId: id, title: 'Sama' });
    const ids = async (q: Record<string, string>) => (await list(q)).items.map((i) => i.familyId);
    expect(await ids({ sortBy: 'title' })).toEqual(['fam-a', 'fam-b', 'fam-c']);
    expect(await ids({ sortBy: 'title', order: 'desc' })).toEqual(['fam-a', 'fam-b', 'fam-c']);
    expect(await ids({})).toEqual(['fam-a', 'fam-b', 'fam-c']);
  });
});

describe('paging (BR5.7)', () => {
  beforeEach(async () => {
    for (let i = 1; i <= 30; i++) {
      await seedFamily(prisma, { title: `D${String(i).padStart(2, '0')}`, versions: [{ createdAt: `2026-11-${String(i).padStart(2, '0')}T03:00:00Z` }] });
    }
  });

  it('gives 25 rows on page 1 and the rest on page 2, with the total before paging', async () => {
    const p1 = await list({ page: '1' });
    const p2 = await list({ page: '2' });
    expect([p1.items.length, p1.total, p2.items.length, p2.total]).toEqual([25, 30, 5, 30]);
    expect(p1.items[0]!.title).toBe('D30');
    expect(p2.items.at(-1)?.title).toBe('D01');
    expect(new Set([...p1.items, ...p2.items].map((i) => i.id)).size).toBe(30);
  });

  it('answers a page past the end with no items and the right total', async () => {
    expect(await list({ page: '3' })).toMatchObject({ items: [], total: 30, page: 3 });
    expect(await list({ page: '99999' })).toMatchObject({ items: [], total: 30 });
  });

  it('counts the total after filtering, not the whole table', async () => {
    expect(await list({ search: 'D1' })).toMatchObject({ total: 10 });
  });
});

describe('step count and names from the snapshot (BR5.8)', () => {
  it('counts the rows and returns the first three names in order', async () => {
    await seedFamily(prisma, { title: 'S', versions: [{ steps: ['Satu', 'Dua', 'Tiga', 'Empat', 'Lima'] }] });
    const row = (await list()).items[0]!;
    expect(row.stepCount).toBe(5);
    expect(row.stepNames).toEqual(['Satu', 'Dua', 'Tiga']);
  });

  it('has 0 and no names for a DDCL without steps, and fewer than three when there are fewer rows', async () => {
    await seedFamily(prisma, { title: 'Kosong' });
    await seedFamily(prisma, { title: 'Dua', versions: [{ steps: ['A', 'B'], createdAt: '2026-12-01T00:00:00Z' }] });
    const rows = (await list({ sortBy: 'title' })).items;
    expect(rows.find((r) => r.title === 'Kosong')).toMatchObject({ stepCount: 0, stepNames: [] });
    expect(rows.find((r) => r.title === 'Dua')).toMatchObject({ stepCount: 2, stepNames: ['A', 'B'] });
  });

  it('keeps a name of a step deleted from the Library (stepId null) and counts duplicate rows', async () => {
    const [id] = await seedFamily(prisma, { title: 'S', versions: [{ steps: ['Sama', 'Sama'] }] });
    expect(await prisma.checklistItem.count({ where: { ddclId: id, stepId: null } })).toBe(2);
    expect((await list()).items[0]).toMatchObject({ stepCount: 2, stepNames: ['Sama', 'Sama'] });
  });

  it('breaks an equal order by item id', async () => {
    const [id] = await seedFamily(prisma, { title: 'S' });
    for (const [rowId, name] of [['x2', 'Kedua'], ['x1', 'Pertama']] as const) {
      await prisma.checklistItem.create({ data: { id: rowId, ddclId: id as string, order: 1, stepSnapshot: { name } } });
    }
    expect((await list()).items[0]!.stepNames).toEqual(['Pertama', 'Kedua']);
  });

  it('counts the newest version only and never reads or returns parameterValues', async () => {
    await seedFamily(prisma, { title: 'S', versions: [{ steps: ['Lama'] }, { steps: ['Baru1', 'Baru2'] }] });
    const page = await list();
    expect(page.items[0]).toMatchObject({ stepCount: 2, stepNames: ['Baru1', 'Baru2'] });
    expect(JSON.stringify(page)).not.toMatch(/NILAI-RAHASIA|parameterValues/);
  });
});

describe('creator (BR5.10)', () => {
  it('shows the creator name, also of a deactivated account, and Tidak diketahui when empty', async () => {
    const active = await makeUser(prisma, { name: 'Dewi' });
    const inactive = await makeUser(prisma, { name: 'Eko', status: 'inactive' });
    await seedFamily(prisma, { title: 'a', versions: [{ creatorId: active.id }] });
    await seedFamily(prisma, { title: 'b', versions: [{ creatorId: inactive.id }] });
    await seedFamily(prisma, { title: 'c', versions: [{ creatorId: null }] });
    const rows = (await list({ sortBy: 'title' })).items;
    expect(rows.map((r) => r.createdByName)).toEqual(['Dewi', 'Eko', 'Tidak diketahui']);
    expect(JSON.stringify(rows)).not.toMatch(/@example\.test/);
  });
});

describe('cost and safety (BR5.9, BR5.16, NFR3.40, NFR3.41)', () => {
  const countingPrisma = () => {
    const queries: string[] = [];
    const p = new PrismaClient({ datasources: { db: { url: testDatabaseUrl() } }, log: [{ emit: 'event', level: 'query' }] });
    (p as unknown as { $on: (e: string, cb: (x: { query: string }) => void) => void }).$on('query', (e) => queries.push(e.query));
    return { p, queries };
  };

  it('reads with the same number of statements for 1 row and for 25 rows', async () => {
    const creator = await makeUser(prisma, { name: 'U' });
    const { p, queries } = countingPrisma();
    try {
      await seedFamily(prisma, { title: 'one', versions: [{ steps: ['a'], creatorId: creator.id }, { creatorId: creator.id }] });
      await list({}, repoFor(p));
      const one = queries.filter((q) => /^\s*(SELECT|WITH)/i.test(q)).length;
      for (let i = 0; i < 24; i++) await seedFamily(prisma, { title: `m${i}`, versions: [{ steps: ['a', 'b'], creatorId: creator.id }] });
      queries.length = 0;
      expect((await list({}, repoFor(p))).items).toHaveLength(25);
      const many = queries.filter((q) => /^\s*(SELECT|WITH)/i.test(q)).length;
      expect(one).toBeLessThanOrEqual(5);
      expect(many).toBe(one);
    } finally {
      await p.$disconnect();
    }
  });

  it('writes nothing: every row of both tables is byte-for-byte the same afterwards (xmin included)', async () => {
    const creator = await makeUser(prisma);
    await seedFamily(prisma, { title: 'a', versions: [{ steps: ['x'], creatorId: creator.id }, { creatorId: creator.id }] });
    const dump = async () =>
      JSON.stringify([
        await prisma.$queryRaw`SELECT xmin::text, * FROM "DdclDocument" ORDER BY "id"`,
        await prisma.$queryRaw`SELECT xmin::text, * FROM "ChecklistItem" ORDER BY "id"`,
      ]);
    const before = await dump();
    await list();
    await list({ search: 'a', status: 'Draft' });
    expect(await dump()).toBe(before);
  });

  it('answers from one snapshot even when a DDCL is saved between the reads', async () => {
    const creator = await makeUser(prisma);
    const [v1] = await seedFamily(prisma, { title: 'Snap', versions: [{ creatorId: creator.id }] });
    let fired = false;
    // After the first read (total and page) a new version is committed through another connection; the
    // later reads of the same list must still see the state of the first read.
    const hooked = new Proxy(prisma, {
      get(target, prop) {
        if (prop !== '$transaction') return Reflect.get(target, prop);
        return (fn: (tx: unknown) => unknown, opts: unknown) =>
          target.$transaction(
            (tx) =>
              fn(
                new Proxy(tx, {
                  get(t, p) {
                    if (p !== 'user') return Reflect.get(t, p);
                    return {
                      findMany: async (args: never) => {
                        if (!fired) {
                          fired = true;
                          await prisma.ddclDocument.create({ data: { familyId: v1 as string, versionNumber: 2, title: 'Snap v2', parentDdclId: v1 as string, createdByUserId: creator.id } });
                        }
                        return t.user.findMany(args);
                      },
                    };
                  },
                }),
              ) as never,
            opts as never,
          );
      },
    });
    const page = await list({}, repoFor(hooked as PrismaClient));
    expect(fired).toBe(true);
    expect(page.items[0]!.versions.map((v) => v.versionNumber)).toEqual([1]);
    expect(page.items[0]!.id).toBe(v1);
    // A new request sees the new version.
    expect((await list()).items[0]!.versionNumber).toBe(2);
  });
});
