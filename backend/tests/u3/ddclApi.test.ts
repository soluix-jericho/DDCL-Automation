import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { sendAs } from './api.helpers';
import { ddclBody, makeBundle, makeDdclViaApi, makeStep, makeStepWithRollback, makeU3App } from './helpers';
import type { Repository } from '../../src/repository';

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

describe('POST /ddcls and GET /ddcls/:id', () => {
  it('creates a Draft (201) with versions, capture columns and lock info; GET returns the same shape', async () => {
    const d = await makeDdclViaApi(app, 'editor', 'DDCL 1');
    expect(d).toMatchObject({ status: 'Draft', familyId: d.id, versionNumber: 1, tabLabel: '2026-10-26' });
    expect(d.lock.renewEveryMs).toBe(300_000);
    const got = (await sendAs(app, 'viewer', 'GET', `/ddcls/${d.id}`)).json();
    expect(got.capture.columns).toEqual(['Step', 'Actual Time', 'Capture Before', 'Capture After']);
    expect(got.versions).toEqual([{ id: d.id, versionNumber: 1, title: 'DDCL 1', status: 'Draft' }]);
    expect(got.lock).toMatchObject({ lockedBy: 'editor', lockedByMe: false });
    expect((await sendAs(app, 'editor', 'GET', '/ddcls/nope')).statusCode).toBe(404);
  });

  it('answers 400 listing every missing field, and saves nothing', async () => {
    const res = await sendAs(app, 'editor', 'POST', '/ddcls', { title: '', releaseHeader: { date: '2026-10-26' } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'validation_error', fields: ['title', 'startDate', 'impactedSystem', 'environment', 'phaseRelease', 'releaseObjective'] });
    expect(await prisma.ddclDocument.count()).toBe(0);
  });

  it('answers 400 with a clean message for an empty or malformed body', async () => {
    expect((await sendAs(app, 'editor', 'POST', '/ddcls', {})).statusCode).toBe(400);
    const res = await app.rawInject({ method: 'POST', url: '/api/v1/ddcls', headers: { ...app.as('editor'), 'content-type': 'application/json' }, payload: '{bad' });
    expect(res.statusCode).toBe(400);
  });

  it('answers 413 above 256 KB; POST /capture-notes does not exist', async () => {
    const big = await sendAs(app, 'editor', 'POST', '/ddcls', ddclBody('t', { technicalChange: 'x'.repeat(300 * 1024) }));
    expect(big.statusCode).toBe(413);
    const d = await makeDdclViaApi(app);
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/capture-notes`, {})).statusCode).toBe(404);
  });

  it('PATCH updates the header; emptying a required field is 400 with the field name', async () => {
    const d = await makeDdclViaApi(app);
    const ok = await sendAs(app, 'editor', 'PATCH', `/ddcls/${d.id}`, { releaseHeader: { environment: 'UAT' } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().releaseHeader.environment).toBe('UAT');
    const bad = await sendAs(app, 'editor', 'PATCH', `/ddcls/${d.id}`, { releaseHeader: { environment: '' } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().fields).toEqual(['environment']);
  });
});

describe('checklist, bundle and rollback routes', () => {
  it('adds, patches, duplicates and deletes rows with the right codes and bodies', async () => {
    const d = await makeDdclViaApi(app);
    const s = await makeStepWithRollback(repo, 'S');
    const add = await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/checklist-items`, { stepId: s.id, parameterValues: { file: 'a' } });
    expect(add.statusCode).toBe(201);
    const item = add.json();
    expect(item).toMatchObject({ order: 1, parameterValues: { file: 'a' }, source: 'step' });
    expect((await sendAs(app, 'editor', 'PATCH', `/ddcls/${d.id}/checklist-items/${item.id}`, { parameterValues: { file: 'b' } })).json().parameterValues).toEqual({ file: 'b' });
    expect((await sendAs(app, 'editor', 'PATCH', `/ddcls/${d.id}/checklist-items/${item.id}`, {})).statusCode).toBe(400);
    expect((await sendAs(app, 'editor', 'PATCH', `/ddcls/${d.id}/checklist-items/${item.id}`, { parameterValues: { zzz: 'b' } })).statusCode).toBe(400);
    const dup = await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/checklist-items/${item.id}/duplicate`);
    expect(dup.statusCode).toBe(201);
    expect(dup.json().order).toBe(2);
    expect((await sendAs(app, 'editor', 'DELETE', `/ddcls/${d.id}/checklist-items/${item.id}`)).statusCode).toBe(204);
    expect((await sendAs(app, 'editor', 'DELETE', `/ddcls/${d.id}/checklist-items/${item.id}`)).statusCode).toBe(404);
    const view = (await sendAs(app, 'viewer', 'GET', `/ddcls/${d.id}`)).json();
    expect(view.checklistItems).toHaveLength(1);
    expect(view.rollbackItems).toHaveLength(1);
    const rid = view.rollbackItems[0].id;
    expect((await sendAs(app, 'editor', 'PATCH', `/ddcls/${d.id}/rollback-items/${rid}`, { order: 1 })).statusCode).toBe(200);
    expect((await sendAs(app, 'editor', 'DELETE', `/ddcls/${d.id}/rollback-items/${rid}`)).statusCode).toBe(204);
  });

  it('installs a bundle (201, flags an empty rollback) and 404s for an unknown bundle or step', async () => {
    const d = await makeDdclViaApi(app);
    const f = await makeStep(repo, { name: 'F' });
    const bundle = await makeBundle(repo, [f.id]);
    const res = await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/bundle-items`, { bundleId: bundle.id });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ added: 1, rollbackAdded: 0, bundleHasNoRollback: true });
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/bundle-items`, { bundleId: 'nope' })).statusCode).toBe(404);
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/checklist-items`, { stepId: 'nope' })).statusCode).toBe(404);
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/bundle-items`, {})).statusCode).toBe(400);
  });

  it('writes by someone else are 409 locked_by_other naming the holder; after release they get lock_required', async () => {
    const d = await makeDdclViaApi(app, 'editor');
    const s = await makeStep(repo, { name: 'S' });
    const res = await sendAs(app, 'admin', 'POST', `/ddcls/${d.id}/checklist-items`, { stepId: s.id });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'locked_by_other', lockedBy: 'editor' });
    await sendAs(app, 'editor', 'DELETE', `/ddcls/${d.id}/lock`);
    const again = await sendAs(app, 'admin', 'POST', `/ddcls/${d.id}/checklist-items`, { stepId: s.id });
    expect(again.json().error).toBe('lock_required');
  });
});
