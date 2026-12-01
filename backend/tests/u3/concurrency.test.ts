import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Repository } from '../../src/repository';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { makeUser } from '../u4/helpers';
import { forceStatus, lockAs, makeDdclViaRepo, makeStep, makeU3App, setLockedAt } from './helpers';

let prisma: PrismaClient;
let app: AuthApp;
let repo: Repository;
let E: string;
beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
  ({ app, repo } = await makeU3App(prisma));
  E = app.users.editor.id;
});
afterEach(async () => {
  await app.close();
});

const settle = (ps: Array<Promise<unknown>>) => Promise.allSettled(ps);
const ok = (rs: PromiseSettledResult<unknown>[]) => rs.filter((r) => r.status === 'fulfilled').length;
const codes = (rs: PromiseSettledResult<unknown>[]) =>
  rs.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map((r) => (r.reason as { code?: string }).code);

describe('concurrent DDCL writes (NFR3.31, NFR3.33)', () => {
  it('two simultaneous submits: exactly one wins, the other gets status_conflict', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const rs = await settle([repo.submit(d.id, E), repo.submit(d.id, E)]);
    expect(ok(rs)).toBe(1);
    expect(codes(rs)).toEqual(['status_conflict']);
    expect((await repo.getDdcl(d.id, E)).status).toBe('Sudah Dikirim');
  });

  it('two simultaneous revisions: exactly one v2 and one 409 newer_version_exists', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await forceStatus(prisma, d.id, 'Sudah Dikirim');
    const rs = await settle([repo.createVersion(d.id, E), repo.createVersion(d.id, app.users.admin.id)]);
    expect(ok(rs)).toBe(1);
    expect(codes(rs)).toEqual(['newer_version_exists']);
    expect(await prisma.ddclDocument.count({ where: { versionNumber: 2 } })).toBe(1);
  });

  it('two simultaneous lock grabs of a free Draft: one holder, one locked_by_other', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await prisma.$executeRaw`UPDATE "DdclDocument" SET "lockedByUserId" = NULL, "lockedAt" = NULL WHERE id = ${d.id}`;
    const other = await makeUser(prisma, { role: 'editor' });
    const rs = await settle([repo.acquireLock(d.id, E), repo.acquireLock(d.id, other.id)]);
    expect(ok(rs)).toBe(1);
    expect(codes(rs)).toEqual(['locked_by_other']);
  });

  it('simultaneous PATCH /dates never let a conflicting order through', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await forceStatus(prisma, d.id, 'Tereksekusi'); // sent 11-01, executed 11-02
    // Each alone is fine; together (sent 11-10 and executed 11-05) they would break the order.
    const rs = await settle([
      repo.patchDates(d.id, E, { sentAt: '2026-11-10T00:00:00Z' }),
      repo.patchDates(d.id, E, { executedAt: '2026-11-05T00:00:00Z' }),
    ]);
    expect(ok(rs)).toBe(1);
    const row = await prisma.ddclDocument.findUniqueOrThrow({ where: { id: d.id } });
    expect(row.sentAt!.getTime()).toBeLessThanOrEqual(row.executedAt!.getTime());
  });

  it('saves racing an expired lock: the other editor wins and the stale write is refused', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const s = await makeStep(repo, { name: 'S' });
    const other = await makeUser(prisma, { role: 'editor' });
    await setLockedAt(prisma, d.id, 16);
    const rs = await settle([
      repo.addChecklistItem(d.id, { stepId: s.id, order: undefined, parameterValues: null }, E),
      repo.acquireLock(d.id, other.id),
    ]);
    // Either order is legal, but the stale holder may only save when it renewed before the takeover.
    const stored = await prisma.checklistItem.count();
    const saved = rs[0]!.status === 'fulfilled';
    expect(stored).toBe(saved ? 1 : 0);
    const row = await prisma.ddclDocument.findUniqueOrThrow({ where: { id: d.id } });
    expect(row.lockedByUserId).toBe(saved ? E : other.id);
  });

  it('adding a step while the Library deletes it ends in success or a clean error, never in half-written data', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const s = await makeStep(repo, { name: 'Dilomba' });
    const rs = await settle([
      repo.addChecklistItem(d.id, { stepId: s.id, order: undefined, parameterValues: null }, E),
      repo.deleteStep(s.id),
    ]);
    for (const r of rs) {
      if (r.status === 'rejected') expect(['NotFoundError', 'RetryExhausted', 'ServiceBusyError', 'PrismaClientKnownRequestError']).toContain((r.reason as Error).name);
    }
    const items = await prisma.checklistItem.findMany({ where: { ddclId: d.id } });
    for (const it of items) expect(it.stepSnapshot).toMatchObject({ name: 'Dilomba' });
    expect(await prisma.rollbackItem.count()).toBe(0);
    await lockAs(prisma, d.id, E); // the DDCL is still usable
  }, 30000);
});
