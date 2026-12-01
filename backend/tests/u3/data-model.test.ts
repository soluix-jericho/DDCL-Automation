import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPrisma, makeDdcl, truncateAll } from '../helpers/db';
import { makeUser } from '../u4/helpers';

let prisma: PrismaClient;
beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
});

const code = (p: Promise<unknown>) => p.then(() => null, (e: { code?: string; message: string }) => e.code ?? e.message);
const pgError = (p: Promise<unknown>) => p.then(() => '', (e: Error) => e.message);

describe('U3 data model (database behaviour)', () => {
  it('defaults: Draft, version 1, no dates, no lock; checklist source defaults to step', async () => {
    const d = await makeDdcl(prisma);
    expect(d).toMatchObject({ status: 'Draft', versionNumber: 1, familyId: d.id, parentDdclId: null, sentAt: null, lockedByUserId: null });
    const item = await prisma.checklistItem.create({ data: { ddclId: d.id, stepSnapshot: {} } });
    expect(item.source).toBe('step');
  });

  it('rejects two rows with the same (familyId, versionNumber)', async () => {
    const a = await makeDdcl(prisma);
    expect(await code(makeDdcl(prisma, { familyId: a.id, versionNumber: 1 }))).toBe('P2002');
  });

  it('rejects a parent that is the row itself, and refuses to delete a parent that still has children', async () => {
    const a = await makeDdcl(prisma);
    expect(await pgError(prisma.ddclDocument.update({ where: { id: a.id }, data: { parentDdclId: a.id } }))).toMatch(/parent_not_self/);
    await makeDdcl(prisma, { familyId: a.id, versionNumber: 2, parentDdclId: a.id });
    expect(await code(prisma.ddclDocument.delete({ where: { id: a.id } }))).toBe('P2003');
  });

  it('refuses status/date states that are not consistent (CHECK constraints)', async () => {
    const d = await makeDdcl(prisma);
    const upd = (data: Record<string, unknown>) => prisma.ddclDocument.update({ where: { id: d.id }, data });
    // Draft with a status date
    expect(await pgError(upd({ sentAt: new Date() }))).toMatch(/status_dates/);
    // Sudah Dikirim without sentAt
    expect(await pgError(upd({ status: 'SudahDikirim' }))).toMatch(/status_dates/);
    // dates out of order
    expect(
      await pgError(upd({ status: 'Tereksekusi', sentAt: new Date('2026-11-05'), executedAt: new Date('2026-11-01') })),
    ).toMatch(/dates_ordered/);
    // a valid step forward is accepted
    await expect(upd({ status: 'SudahDikirim', sentAt: new Date('2026-11-01') })).resolves.toBeDefined();
  });

  it('keeps lockedByUserId and lockedAt together (both set or both empty)', async () => {
    const d = await makeDdcl(prisma);
    const u = await makeUser(prisma);
    expect(await pgError(prisma.ddclDocument.update({ where: { id: d.id }, data: { lockedByUserId: u.id } }))).toMatch(/lock_pair/);
    await expect(
      prisma.ddclDocument.update({ where: { id: d.id }, data: { lockedByUserId: u.id, lockedAt: new Date() } }),
    ).resolves.toBeDefined();
  });

  it('removes a RollbackItem with its paired ChecklistItem, but not when the Library step is deleted', async () => {
    const d = await makeDdcl(prisma);
    const step = await prisma.step.create({ data: { name: 'S', category: 'Database' } });
    const item = await prisma.checklistItem.create({ data: { ddclId: d.id, stepId: step.id, stepSnapshot: {} } });
    await prisma.rollbackItem.create({ data: { ddclId: d.id, checklistItemId: item.id, order: 1, source: 'step', stepSnapshot: {} } });
    await prisma.rollbackItem.create({ data: { ddclId: d.id, order: 2, source: 'bundle', stepSnapshot: {} } });
    // Library delete of a step used by an item is refused at the database (the app detaches it first, U2).
    expect(await code(prisma.step.delete({ where: { id: step.id } }))).toBe('P2003');
    await prisma.checklistItem.delete({ where: { id: item.id } });
    expect(await prisma.rollbackItem.count()).toBe(1); // the bundle rollback stays
  });

  it('has the expected indexes and constraints in the catalog', async () => {
    const idx = (await prisma.$queryRaw<Array<{ indexname: string }>>`SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`).map((r) => r.indexname);
    for (const name of [
      'DdclDocument_familyId_versionNumber_key',
      'DdclDocument_parentDdclId_idx',
      'ChecklistItem_ddclId_idx',
      'RollbackItem_ddclId_idx',
      'RollbackItem_checklistItemId_idx',
    ]) expect(idx).toContain(name);
    const cons = (await prisma.$queryRaw<Array<{ conname: string }>>`SELECT conname FROM pg_constraint`).map((r) => r.conname);
    for (const name of ['DdclDocument_parent_not_self', 'DdclDocument_dates_ordered', 'DdclDocument_lock_pair', 'DdclDocument_status_dates'])
      expect(cons).toContain(name);
  });
});
