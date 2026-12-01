import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ForbiddenError } from '../../src/errors';
import type { Repository } from '../../src/repository';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { forceStatus, makeDdclViaRepo, makeStep, makeStepWithRollback, makeU3App } from './helpers';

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

describe('createVersion (BR3.14, BR3.15)', () => {
  it('copies everything as a Draft locked by the caller, named "<title> v2", linked to its parent', async () => {
    const d = await makeDdclViaRepo(app, repo, 'editor', 'DDCL BCAS PROD 202611');
    const paired = await makeStepWithRollback(repo, 'P');
    const item = await repo.addChecklistItem(d.id, { stepId: paired.id, order: undefined, parameterValues: { file: 'f' } }, E);
    await repo.patchRollbackItem(d.id, item.rollbackItemId!, { order: undefined, hasValues: true, parameterValues: { pod: 'p' } }, E);
    await repo.submit(d.id, E);
    const v2 = await repo.createVersion(d.id, app.users.admin.id);
    expect(v2).toMatchObject({ title: 'DDCL BCAS PROD 202611 v2', status: 'Draft', versionNumber: 2, familyId: d.id, parentDdclId: d.id, sentAt: null });
    expect(v2.lock).toMatchObject({ lockedBy: 'admin', lockedByMe: true });
    expect(v2.createdByUserId).toBe(app.users.admin.id);
    expect(v2.checklistItems).toHaveLength(1);
    expect(v2.checklistItems[0]).toMatchObject({ parameterValues: { file: 'f' }, source: 'step' });
    expect(v2.rollbackItems[0]).toMatchObject({ parameterValues: { pod: 'p' }, checklistItemId: v2.checklistItems[0]!.id });
    expect(v2.checklistItems[0]!.id).not.toBe(item.id);
    expect(v2.versions.map((x) => [x.versionNumber, x.title])).toEqual([[1, 'DDCL BCAS PROD 202611'], [2, 'DDCL BCAS PROD 202611 v2']]);
    const origin = await repo.getDdcl(d.id, E);
    expect(origin.status).toBe('Sudah Dikirim');
    expect(origin.checklistItems[0]!.id).toBe(item.id);
  });

  it('names v3 from the title of version 1 and links it to v2; works from Tereksekusi and Di-rollback', async () => {
    const d = await makeDdclViaRepo(app, repo, 'editor', 'Rilis');
    await repo.submit(d.id, E);
    await repo.execute(d.id, E);
    const v2 = await repo.createVersion(d.id, E);
    await repo.submit(v2.id, E);
    await repo.execute(v2.id, E);
    await repo.rollback(v2.id, E);
    const v3 = await repo.createVersion(v2.id, E);
    expect(v3).toMatchObject({ title: 'Rilis v3', versionNumber: 3, parentDdclId: v2.id, familyId: d.id });
  });

  it('keeps the snapshot as it was: a Library change or deleted step does not reach the copy', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const s = await makeStep(repo, { name: 'Nama Asli' });
    await repo.addChecklistItem(d.id, { stepId: s.id, order: undefined, parameterValues: null }, E);
    await repo.submit(d.id, E);
    await repo.deleteStep(s.id);
    const v2 = await repo.createVersion(d.id, E);
    expect(v2.checklistItems[0]).toMatchObject({ stepId: null });
    expect(v2.checklistItems[0]?.step.name).toBe('Nama Asli');
  });

  it('is refused from a Draft (403) and from a version that is no longer the newest (409 with the latest id)', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await expect(repo.createVersion(d.id, E)).rejects.toBeInstanceOf(ForbiddenError);
    await repo.submit(d.id, E);
    const v2 = await repo.createVersion(d.id, E);
    await expect(repo.createVersion(d.id, E)).rejects.toMatchObject({ code: 'newer_version_exists', extra: { latestId: v2.id } });
    expect(await prisma.ddclDocument.count()).toBe(2);
  });

  it('a Draft with a child cannot be deleted by the foreign key, and a Draft never has one', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await forceStatus(prisma, d.id, 'Sudah Dikirim');
    await repo.createVersion(d.id, E);
    await expect(prisma.ddclDocument.delete({ where: { id: d.id } })).rejects.toMatchObject({ code: 'P2003' });
  });
});
