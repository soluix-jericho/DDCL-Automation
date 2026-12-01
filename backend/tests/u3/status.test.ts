import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DdclReadOnlyError, ForbiddenError, ValidationError } from '../../src/errors';
import type { Repository } from '../../src/repository';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { forceStatus, makeBundle, makeDdclViaRepo, makeStep, makeStepWithRollback, makeU3App, setLockedAt } from './helpers';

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

describe('status path (BR3.7, BR3.8)', () => {
  it('walks Draft -> Sudah Dikirim -> Tereksekusi -> Di-rollback with automatic dates, in order', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const sent = await repo.submit(d.id, E);
    expect(sent.status).toBe('Sudah Dikirim');
    expect(sent.sentAt).not.toBeNull();
    expect(sent.lock.lockedBy).toBeNull(); // submit releases the lock
    const done = await repo.execute(d.id, E);
    expect(done.status).toBe('Tereksekusi');
    expect(new Date(done.executedAt!).getTime()).toBeGreaterThanOrEqual(new Date(done.sentAt!).getTime());
    const back = await repo.rollback(d.id, E, {}, 'gagal uji');
    expect(back).toMatchObject({ status: 'Di-rollback', rollbackNote: 'gagal uji' });
    expect(new Date(back.rolledBackAt!).getTime()).toBeGreaterThanOrEqual(new Date(back.executedAt!).getTime());
  });

  it('uses a date the user gives, in the future too, and the automatic one never goes before it', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const future = new Date(Date.now() + 5 * 86_400_000);
    const sent = await repo.submit(d.id, E, { sentAt: future });
    expect(new Date(sent.sentAt!).getTime()).toBe(future.getTime());
    const done = await repo.execute(d.id, E); // database "now" is before sentAt: it must not violate the order
    expect(new Date(done.executedAt!).getTime()).toBeGreaterThanOrEqual(future.getTime());
  });

  it('answers 409 status_conflict with the current status when the button does not match', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await expect(repo.execute(d.id, E)).rejects.toMatchObject({ code: 'status_conflict', extra: { status: 'Draft' } });
    await repo.submit(d.id, E);
    await expect(repo.submit(d.id, E)).rejects.toMatchObject({ code: 'status_conflict', extra: { status: 'Sudah Dikirim' } });
    await expect(repo.rollback(d.id, E)).rejects.toMatchObject({ code: 'status_conflict', extra: { status: 'Sudah Dikirim' } });
    await repo.execute(d.id, E);
    await repo.rollback(d.id, E);
    await expect(repo.rollback(d.id, E)).rejects.toMatchObject({ code: 'status_conflict', extra: { status: 'Di-rollback' } });
  });

  it('refuses a date that breaks the order (400 naming the pair) and leaves the status', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await repo.submit(d.id, E, { sentAt: new Date('2026-11-05T00:00:00Z') });
    const err = await repo.execute(d.id, E, { executedAt: new Date('2026-11-01T00:00:00Z') }).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields).toEqual(['sentAt', 'executedAt']);
    expect((await repo.getDdcl(d.id, E)).status).toBe('Sudah Dikirim');
  });

  it('submit needs a complete header (400 naming every missing field) and the caller\'s lock', async () => {
    const empty = await repo.createDdcl({ title: 'Kosong', releaseHeader: {} }, E);
    const err = await repo.submit(empty.id, E).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields).toEqual(['date', 'startDate', 'impactedSystem', 'environment', 'phaseRelease', 'releaseObjective']);
    const d = await makeDdclViaRepo(app, repo);
    await setLockedAt(prisma, d.id, 16);
    await expect(repo.submit(d.id, E)).rejects.toMatchObject({ code: 'lock_required' });
    await expect(repo.submit(d.id, app.users.admin.id)).rejects.toMatchObject({ code: 'lock_required' }); // expired, so nobody holds it
    expect((await repo.getDdcl(d.id, E)).status).toBe('Draft');
  });
});

describe('patchDates (BR3.7)', () => {
  it('is refused in Draft (403) and for a date the status has not reached (400)', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await expect(repo.patchDates(d.id, E, { sentAt: '2026-11-01' })).rejects.toBeInstanceOf(ForbiddenError);
    await forceStatus(prisma, d.id, 'Sudah Dikirim');
    await expect(repo.patchDates(d.id, E, { executedAt: '2026-11-09' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('corrects reached dates without an edit lock, checks the order against stored values and refuses a conflict', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await forceStatus(prisma, d.id, 'Di-rollback'); // sent 11-01, executed 11-02, rolled back 11-03
    const v = await repo.patchDates(d.id, app.users.admin.id, { executedAt: '2026-11-02T12:00:00Z' });
    expect(v.executedAt).toBe('2026-11-02T12:00:00.000Z');
    const err = await repo.patchDates(d.id, E, { sentAt: '2026-11-10T00:00:00Z' }).catch((e) => e);
    expect(err.fields).toEqual(['sentAt', 'executedAt']);
    expect((await repo.getDdcl(d.id, E)).sentAt).toBe('2026-11-01T00:00:00.000Z');
    await expect(repo.patchDates(d.id, E, {})).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('read-only after sending (BR3.11)', () => {
  it('refuses every content write with the read-only error and changes nothing', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const paired = await makeStepWithRollback(repo, 'P');
    const f = await makeStep(repo, { name: 'F' });
    const bundle = await makeBundle(repo, [f.id]);
    const item = await repo.addChecklistItem(d.id, { stepId: paired.id, order: undefined, parameterValues: null }, E);
    const rid = item.rollbackItemId as string;
    await repo.submit(d.id, E);
    const before = JSON.stringify(await repo.getDdcl(d.id, E));
    const calls: Array<() => Promise<unknown>> = [
      () => repo.patchHeader(d.id, E, { title: 'X' }),
      () => repo.addChecklistItem(d.id, { stepId: f.id, order: undefined, parameterValues: null }, E),
      () => repo.patchChecklistItem(d.id, item.id, { order: 1, hasValues: false, parameterValues: undefined }, E),
      () => repo.deleteChecklistItem(d.id, item.id, E),
      () => repo.duplicateChecklistItem(d.id, item.id, E),
      () => repo.installBundle(d.id, bundle.id, undefined, E),
      () => repo.patchRollbackItem(d.id, rid, { order: 1, hasValues: false, parameterValues: undefined }, E),
      () => repo.deleteRollbackItem(d.id, rid, E),
      () => repo.acquireLock(d.id, E),
    ];
    for (const call of calls) await expect(call()).rejects.toBeInstanceOf(DdclReadOnlyError);
    expect(JSON.stringify(await repo.getDdcl(d.id, E))).toBe(before);
  });

  it('a lock that runs out in the middle of a save lets nothing through (409 lock_required)', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const f = await makeStep(repo, { name: 'F' });
    await setLockedAt(prisma, d.id, 16);
    await expect(repo.addChecklistItem(d.id, { stepId: f.id, order: undefined, parameterValues: null }, E)).rejects.toMatchObject({ code: 'lock_required' });
    await expect(repo.deleteDdcl(d.id, E)).resolves.toBeUndefined(); // an expired lock does not block the admin-level delete
  });
});

describe('deleteDdcl (BR3.16)', () => {
  it('removes a Draft with all child rows; refuses a sent one (403) and one locked by someone else (409)', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const paired = await makeStepWithRollback(repo, 'P');
    await repo.addChecklistItem(d.id, { stepId: paired.id, order: undefined, parameterValues: null }, E);
    await expect(repo.deleteDdcl(d.id, app.users.admin.id)).rejects.toMatchObject({ code: 'locked_by_other' });
    await repo.deleteDdcl(d.id, E);
    expect(await prisma.ddclDocument.count()).toBe(0);
    expect(await prisma.checklistItem.count()).toBe(0);
    expect(await prisma.rollbackItem.count()).toBe(0);
    expect(await prisma.releaseHeader.count()).toBe(0);
    const sent = await makeDdclViaRepo(app, repo);
    await forceStatus(prisma, sent.id, 'Sudah Dikirim');
    await expect(repo.deleteDdcl(sent.id, app.users.admin.id)).rejects.toBeInstanceOf(DdclReadOnlyError);
    expect(await prisma.ddclDocument.count()).toBe(1);
  });
});
