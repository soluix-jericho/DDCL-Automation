import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NotFoundError } from '../../src/errors';
import type { Repository } from '../../src/repository';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { makeBundle, makeDdclViaRepo, makeStep, makeStepWithRollback, makeU3App } from './helpers';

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

describe('installBundle (BR3.6)', () => {
  it('adds members in stored order as source=bundle and the bundle rollback sequence at the end, unreversed', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const [f1, f2] = await Promise.all(['F1', 'F2'].map((n) => makeStep(repo, { name: n })));
    const [r1, r2] = await Promise.all(['R1', 'R2'].map((n) => makeStep(repo, { name: n, kind: 'rollback' })));
    const bundle = await makeBundle(repo, [f1!.id, f2!.id], [r1!.id, r2!.id]);
    const out = await repo.installBundle(d.id, bundle.id, undefined, E);
    expect(out).toEqual({ added: 2, rollbackAdded: 2, bundleHasNoRollback: false });
    const v = await repo.getDdcl(d.id, E);
    expect(v.checklistItems.map((c) => [c.order, c.step.name, c.source, c.noRollback, c.rollbackItemId])).toEqual([
      [1, 'F1', 'bundle', false, null],
      [2, 'F2', 'bundle', false, null],
    ]);
    expect(v.rollbackItems.map((r) => [r.order, r.step.name, r.source, r.checklistItemId])).toEqual([
      [1, 'R1', 'bundle', null],
      [2, 'R2', 'bundle', null],
    ]);
  });

  it('does not install the per-step rollback partners of member steps', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const paired = await makeStepWithRollback(repo, 'P');
    const bundle = await makeBundle(repo, [paired.id], []);
    await repo.installBundle(d.id, bundle.id, undefined, E);
    expect((await repo.getDdcl(d.id, E)).rollbackItems).toHaveLength(0);
  });

  it('reports bundleHasNoRollback when the bundle has none and adds no rollback row', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const f = await makeStep(repo, { name: 'F' });
    const bundle = await makeBundle(repo, [f.id]);
    expect(await repo.installBundle(d.id, bundle.id, undefined, E)).toEqual({ added: 1, rollbackAdded: 0, bundleHasNoRollback: true });
  });

  it('inserts at a position and shifts the existing rows; rollback rows of the DDCL stay before the new ones', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const [s, f1, f2] = await Promise.all(['S', 'F1', 'F2'].map((n) => makeStep(repo, { name: n })));
    await repo.addChecklistItem(d.id, { stepId: s!.id, order: undefined, parameterValues: null }, E);
    const bundle = await makeBundle(repo, [f1!.id, f2!.id]);
    await repo.installBundle(d.id, bundle.id, 1, E);
    expect((await repo.getDdcl(d.id, E)).checklistItems.map((c) => `${c.order}:${c.step.name}`)).toEqual(['1:F1', '2:F2', '3:S']);
  });

  it('404s for an unknown bundle and stores nothing; refuses more than 200 rows', async () => {
    const d = await makeDdclViaRepo(app, repo);
    await expect(repo.installBundle(d.id, 'gone', undefined, E)).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.checklistItem.count()).toBe(0);
    const f = await makeStep(repo, { name: 'F' });
    const bundle = await makeBundle(repo, [f.id]);
    await prisma.checklistItem.createMany({
      data: Array.from({ length: 200 }, (_, i) => ({ ddclId: d.id, order: i + 1, stepSnapshot: {} })),
    });
    await expect(repo.installBundle(d.id, bundle.id, undefined, E)).rejects.toThrow(/Maksimal 200/);
    expect(await prisma.checklistItem.count()).toBe(200);
  });
});
