import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NotFoundError, ValidationError } from '../../src/errors';
import type { Repository } from '../../src/repository';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { makeBundle, makeDdclViaRepo, makeStep, makeStepWithRollback, makeU3App, setLockedAt } from './helpers';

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

const add = (id: string, stepId: string, order?: number, values: Record<string, string> | null = null) =>
  repo.addChecklistItem(id, { stepId, order, parameterValues: values }, E);
const names = async (id: string) => (await repo.getDdcl(id, E)).checklistItems.map((c) => `${c.order}:${c.step.name}`);
const rbOrders = async (id: string) => (await repo.getDdcl(id, E)).rollbackItems.map((r) => r.order);

describe('add (BR3.2, BR3.3, BR3.4)', () => {
  it('adds the row with a snapshot and, for a step with a partner, one rollback row; without one, none', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const plain = await makeStep(repo, { name: 'Polos' });
    const paired = await makeStepWithRollback(repo, 'Kembar');
    const a = await add(d.id, plain.id);
    const b = await add(d.id, paired.id, undefined, { file: 'f1' });
    expect(a.rollbackItemId).toBeNull();
    expect(b.rollbackItemId).not.toBeNull();
    const v = await repo.getDdcl(d.id, E);
    expect(v.rollbackItems).toHaveLength(1);
    expect(v.rollbackItems[0]?.step.name).toBe('Kembar (undo)');
    expect(v.checklistItems[1]?.parameterValues).toEqual({ file: 'f1' });
    const stored = await prisma.checklistItem.findUniqueOrThrow({ where: { id: b.id } });
    expect(stored.stepSnapshot).toMatchObject({ name: 'Kembar', pairedRollback: { name: 'Kembar (undo)' } });
  });

  it('inserts in the middle (shifting the rest) and puts an out-of-range order at the end', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const [s1, s2, s3, s4] = await Promise.all(['S1', 'S2', 'S3', 'S4'].map((n) => makeStep(repo, { name: n })));
    await add(d.id, s1!.id);
    await add(d.id, s2!.id);
    await add(d.id, s3!.id, 1);
    await add(d.id, s4!.id, 99);
    expect(await names(d.id)).toEqual(['1:S3', '2:S1', '3:S2', '4:S4']);
  });

  it('rejects a rollback step (400), an unknown step (404) and stores nothing in either case', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const rb = await makeStep(repo, { name: 'Undo', kind: 'rollback' });
    await expect(add(d.id, rb.id)).rejects.toBeInstanceOf(ValidationError);
    await expect(add(d.id, 'gone')).rejects.toBeInstanceOf(NotFoundError);
    expect(await prisma.checklistItem.count()).toBe(0);
    expect(await prisma.rollbackItem.count()).toBe(0);
  });

  it('refuses a variable the step does not have (400) and refuses the 201st row', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const s = await makeStep(repo, { name: 'S' });
    await expect(add(d.id, s.id, undefined, { nope: 'x' })).rejects.toBeInstanceOf(ValidationError);
    await prisma.checklistItem.createMany({
      data: Array.from({ length: 200 }, (_, i) => ({ ddclId: d.id, stepId: s.id, order: i + 1, stepSnapshot: { id: s.id, name: 'S', category: 'Database', kind: 'forward', columns: [], attachments: [], pairedRollback: null } })),
    });
    await expect(add(d.id, s.id)).rejects.toThrow(/Maksimal 200/);
    expect(await prisma.checklistItem.count()).toBe(200);
  });

  it('needs an active lock of the caller (expired: 409 lock_required, nothing added)', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const s = await makeStep(repo, { name: 'S' });
    await setLockedAt(prisma, d.id, 16);
    await expect(add(d.id, s.id)).rejects.toMatchObject({ code: 'lock_required' });
    expect(await prisma.checklistItem.count()).toBe(0);
  });
});

describe('patch values and order (BR3.3, BR3.4)', () => {
  it('replaces the whole values object; an unknown variable is 400 and the old values stay', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const s = await makeStep(repo, { name: 'S' });
    const item = await add(d.id, s.id, undefined, { file: 'a', pod: 'b' });
    await repo.patchChecklistItem(d.id, item.id, { order: undefined, hasValues: true, parameterValues: { file: 'z', pod: null } }, E);
    expect((await repo.getDdcl(d.id, E)).checklistItems[0]?.parameterValues).toEqual({ file: 'z', pod: null });
    await expect(
      repo.patchChecklistItem(d.id, item.id, { order: undefined, hasValues: true, parameterValues: { bogus: '1' } }, E),
    ).rejects.toBeInstanceOf(ValidationError);
    expect((await repo.getDdcl(d.id, E)).checklistItems[0]?.parameterValues).toEqual({ file: 'z', pod: null });
  });

  it('moving a row closes and opens gaps without duplicates and leaves the rollback order alone', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const [a, b, c] = await Promise.all(['A', 'B', 'C'].map((n) => makeStepWithRollback(repo, n)));
    const ia = await add(d.id, a!.id);
    await add(d.id, b!.id);
    const ic = await add(d.id, c!.id);
    const before = (await repo.getDdcl(d.id, E)).rollbackItems.map((r) => r.id);
    await repo.patchChecklistItem(d.id, ic.id, { order: 1, hasValues: false, parameterValues: undefined }, E);
    expect(await names(d.id)).toEqual(['1:C', '2:A', '3:B']);
    await repo.patchChecklistItem(d.id, ia.id, { order: 50, hasValues: false, parameterValues: undefined }, E);
    expect(await names(d.id)).toEqual(['1:C', '2:B', '3:A']);
    expect((await repo.getDdcl(d.id, E)).rollbackItems.map((r) => r.id)).toEqual(before);
  });

  it('answers 404 for a row that belongs to another DDCL', async () => {
    const d1 = await makeDdclViaRepo(app, repo);
    const d2 = await makeDdclViaRepo(app, repo);
    const s = await makeStep(repo, { name: 'S' });
    const item = await add(d1.id, s.id);
    await expect(repo.patchChecklistItem(d2.id, item.id, { order: 1, hasValues: false, parameterValues: undefined }, E)).rejects.toBeInstanceOf(NotFoundError);
    await expect(repo.deleteChecklistItem(d2.id, item.id, E)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('duplicate and delete (BR3.5, BR3.12)', () => {
  it('duplicates right below with its own rollback pair and identical values; the original is unchanged', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const [a, b] = await Promise.all([makeStepWithRollback(repo, 'A'), makeStep(repo, { name: 'B' })]);
    const ia = await add(d.id, a!.id, undefined, { file: 'x' });
    await add(d.id, b!.id);
    const copy = await repo.duplicateChecklistItem(d.id, ia.id, E);
    expect(copy.order).toBe(2);
    expect(copy.parameterValues).toEqual({ file: 'x' });
    expect(copy.rollbackItemId).not.toBeNull();
    expect(await names(d.id)).toEqual(['1:A', '2:A', '3:B']);
    expect(await rbOrders(d.id)).toEqual([1, 2]);
  });

  it('duplicating a bundle row adds no extra rollback row', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const f = await makeStep(repo, { name: 'F' });
    const r = await makeStep(repo, { name: 'R', kind: 'rollback' });
    const bundle = await makeBundle(repo, [f.id], [r.id]);
    await repo.installBundle(d.id, bundle.id, undefined, E);
    const v = await repo.getDdcl(d.id, E);
    const copy = await repo.duplicateChecklistItem(d.id, v.checklistItems[0]!.id, E);
    expect(copy.source).toBe('bundle');
    expect(copy.rollbackItemId).toBeNull();
    expect((await repo.getDdcl(d.id, E)).rollbackItems).toHaveLength(1);
  });

  it('deleting a row removes its paired rollback row and closes the gaps in both lists', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const [a, b, c] = await Promise.all(['A', 'B', 'C'].map((n) => makeStepWithRollback(repo, n)));
    await add(d.id, a!.id);
    const ib = await add(d.id, b!.id);
    await add(d.id, c!.id);
    await repo.deleteChecklistItem(d.id, ib.id, E);
    const v = await repo.getDdcl(d.id, E);
    expect(v.checklistItems.map((x) => `${x.order}:${x.step.name}`)).toEqual(['1:A', '2:C']);
    expect(v.rollbackItems.map((x) => `${x.order}:${x.step.name}`)).toEqual(['1:A (undo)', '2:C (undo)']);
  });

  it('removes bundle rollback rows one by one (BR3.12) and 404s for an unknown row', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const f = await makeStep(repo, { name: 'F' });
    const [r1, r2] = await Promise.all(['R1', 'R2'].map((n) => makeStep(repo, { name: n, kind: 'rollback' })));
    const bundle = await makeBundle(repo, [f.id], [r1!.id, r2!.id]);
    await repo.installBundle(d.id, bundle.id, undefined, E);
    const rows = (await repo.getDdcl(d.id, E)).rollbackItems;
    await repo.deleteRollbackItem(d.id, rows[0]!.id, E);
    const left = (await repo.getDdcl(d.id, E)).rollbackItems;
    expect(left.map((r) => [r.order, r.step.name])).toEqual([[1, 'R2']]);
    await expect(repo.deleteRollbackItem(d.id, 'nope', E)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('patches a rollback row: values for its own variables, and its own order', async () => {
    const d = await makeDdclViaRepo(app, repo);
    const [a, b] = await Promise.all([makeStepWithRollback(repo, 'A'), makeStepWithRollback(repo, 'B')]);
    await add(d.id, a!.id);
    await add(d.id, b!.id);
    const rows = (await repo.getDdcl(d.id, E)).rollbackItems;
    const out = await repo.patchRollbackItem(d.id, rows[1]!.id, { order: 1, hasValues: true, parameterValues: { pod: 'p-9' } }, E);
    expect(out).toMatchObject({ order: 1, parameterValues: { pod: 'p-9' } });
    expect((await repo.getDdcl(d.id, E)).rollbackItems.map((r) => r.step.name)).toEqual(['B (undo)', 'A (undo)']);
    await expect(repo.patchRollbackItem(d.id, rows[0]!.id, { order: undefined, hasValues: true, parameterValues: { file: 'no' } }, E)).rejects.toBeInstanceOf(ValidationError);
  });
});
