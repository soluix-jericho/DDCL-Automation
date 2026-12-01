import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DdclConflictError, DdclReadOnlyError, NotFoundError, ValidationError } from '../../src/errors';
import type { Repository } from '../../src/repository';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { makeUser } from '../u4/helpers';
import { forceStatus, lockAs, makeDdclViaRepo, makeStep, makeStepWithRollback, makeU3App, setLockedAt, validHeader } from './helpers';

let prisma: PrismaClient;
let app: AuthApp;
let repo: Repository;
beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
  ({ app, repo } = await makeU3App(prisma));
});
afterEach(async () => {
  await app.close();
});

describe('create and read (BR3.1, BR3.9, BR3.13, BR3.14, BR3.15)', () => {
  it('creates a Draft in its own family, version 1, locked by the creator, with the creator name', async () => {
    const d = await makeDdclViaRepo(app, repo);
    expect(d).toMatchObject({ status: 'Draft', versionNumber: 1, familyId: d.id, parentDdclId: null, createdBy: 'editor', tabLabel: '2026-10-26' });
    expect(d.lock).toMatchObject({ lockedBy: 'editor', lockedByMe: true, renewEveryMs: 300_000 });
    expect(d.releaseHeader).toMatchObject({ environment: 'PROD', technicalChange: null });
    expect(d.versions).toEqual([{ id: d.id, versionNumber: 1, title: 'DDCL', status: 'Draft' }]);
  });

  it('reads both lists in order, the empty Capture table and the noRollback marker (no N+1 shape, one object)', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const plain = await makeStep(repo, { name: 'Tanpa rollback' });
    const paired = await makeStepWithRollback(repo, 'Berpasangan');
    const E = app.users.editor.id;
    await repo.addChecklistItem(d.id, { stepId: plain.id, order: undefined, parameterValues: null }, E);
    await repo.addChecklistItem(d.id, { stepId: paired.id, order: undefined, parameterValues: { pod: 'p1' } }, E);
    const v = await repo.getDdcl(d.id, E);
    expect(v.checklistItems.map((c) => [c.order, c.step.name, c.noRollback])).toEqual([[1, 'Tanpa rollback', true], [2, 'Berpasangan', false]]);
    expect(v.checklistItems[1]?.variables).toEqual(['file', 'pod']);
    expect(v.rollbackItems).toHaveLength(1);
    expect(v.rollbackItems[0]).toMatchObject({ order: 1, source: 'step', checklistItemId: v.checklistItems[1]?.id });
    expect(v.capture).toEqual({ columns: ['Step', 'Actual Time', 'Capture Before', 'Capture After'], rows: [] });
  });

  it('shows another user the holder and lockedByMe=false; an expired lock reads as free', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const other = await repo.getDdcl(d.id, app.users.admin.id);
    expect(other.lock).toMatchObject({ lockedBy: 'editor', lockedByMe: false });
    expect(typeof other.lock.lockExpiresAt).toBe('string');
    await setLockedAt(prisma, d.id, 20);
    expect((await repo.getDdcl(d.id, app.users.admin.id)).lock).toMatchObject({ lockedBy: null, lockExpiresAt: null, lockedByMe: false });
  });

  it('answers NotFoundError for an unknown DDCL', async () => {
    await expect(repo.getDdcl('nope', app.users.editor.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('patchHeader (BR3.1, BR3.10, BR3.11)', () => {
  it('changes title and sent fields only; the rest stays', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const v = await repo.patchHeader(d.id, app.users.editor.id, { title: 'Baru', releaseHeader: { environment: 'UAT', technicalChange: 'ubah x' } });
    expect(v.title).toBe('Baru');
    expect(v.releaseHeader).toMatchObject({ environment: 'UAT', impactedSystem: 'CES', technicalChange: 'ubah x', date: '2026-10-26' });
  });

  it('refuses to empty a required field and saves nothing at all', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const err = await repo.patchHeader(d.id, app.users.editor.id, { title: 'Lain', releaseHeader: { environment: '', phaseRelease: 'P9' } }).catch((e) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect(err.fields).toEqual(['environment']);
    const v = await repo.getDdcl(d.id, app.users.editor.id);
    expect(v.title).toBe('DDCL');
    expect(v.releaseHeader?.phaseRelease).toBe('Phase 1');
  });

  it('needs the caller\'s active lock: 409 locked_by_other for someone else, 409 lock_required once it ran out', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await expect(repo.patchHeader(d.id, app.users.admin.id, { title: 'X' })).rejects.toMatchObject({ code: 'locked_by_other' });
    await setLockedAt(prisma, d.id, 16);
    await expect(repo.patchHeader(d.id, app.users.editor.id, { title: 'X' })).rejects.toMatchObject({ code: 'lock_required' });
    expect((await repo.getDdcl(d.id, app.users.editor.id)).title).toBe('DDCL');
  });

  it('is refused with the read-only error once the DDCL is sent', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await forceStatus(prisma, d.id, 'Sudah Dikirim');
    await expect(repo.patchHeader(d.id, app.users.editor.id, { title: 'X' })).rejects.toBeInstanceOf(DdclReadOnlyError);
  });

  it('acquireLock / releaseLock round trip: another user takes it only after release', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const admin = app.users.admin.id;
    await expect(repo.acquireLock(d.id, admin)).rejects.toBeInstanceOf(DdclConflictError);
    await repo.releaseLock(d.id, app.users.editor.id);
    expect((await repo.acquireLock(d.id, admin)).lockedByMe).toBe(true);
    await expect(repo.releaseLock(d.id, app.users.editor.id)).rejects.toMatchObject({ code: 'locked_by_other' });
  });

  it('a second editor can take over an expired lock', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const other = await makeUser(prisma, { role: 'editor' });
    await lockAs(prisma, d.id, app.users.editor.id);
    await setLockedAt(prisma, d.id, 30);
    expect((await repo.acquireLock(d.id, other.id)).lockedByMe).toBe(true);
  });

  it('createDdcl leaves nothing behind when the header write fails', async () => {
    await expect(
      repo.createDdcl({ title: 'Rusak', releaseHeader: validHeader({ environment: 'a\u0000b' }) as never }, app.users.editor.id),
    ).rejects.toBeDefined();
    expect(await prisma.ddclDocument.count()).toBe(0);
    expect(await prisma.releaseHeader.count()).toBe(0);
  });
});
