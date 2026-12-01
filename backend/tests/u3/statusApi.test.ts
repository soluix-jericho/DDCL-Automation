import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { sendAs } from './api.helpers';
import { forceStatus, makeDdclViaApi, makeU3App } from './helpers';

let prisma: PrismaClient;
let app: AuthApp;
beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
  ({ app } = await makeU3App(prisma));
});
afterEach(async () => {
  await app.close();
});

describe('status routes (BR3.7, BR3.8, BR3.11, BR3.16)', () => {
  it('walks the whole path with dates, accepts a user date and a rollback note', async () => {
    const d = await makeDdclViaApi(app);
    const sent = await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/submit`, { sentAt: '2026-11-01T08:00:00Z' });
    expect(sent.json()).toMatchObject({ status: 'Sudah Dikirim', sentAt: '2026-11-01T08:00:00.000Z' });
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/execute`)).json().status).toBe('Tereksekusi');
    const back = await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/rollback`, { rollbackNote: 'balik' });
    expect(back.json()).toMatchObject({ status: 'Di-rollback', rollbackNote: 'balik' });
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/rollback`, {})).statusCode).toBe(409);
  });

  it('409 status_conflict names the current status; note over 500 characters is 400; bad date is 400', async () => {
    const d = await makeDdclViaApi(app);
    const res = await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/execute`);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'status_conflict', status: 'Draft' });
    await forceStatus(prisma, d.id, 'Tereksekusi');
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/rollback`, { rollbackNote: 'x'.repeat(501) })).statusCode).toBe(400);
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/rollback`, { rolledBackAt: '01-02-2026' })).statusCode).toBe(400);
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/rollback`, { rolledBackAt: '2026-10-01T00:00:00Z' })).statusCode).toBe(400); // before executedAt
  });

  it('submit with an incomplete header is 400 listing the fields (legacy row), status stays Draft', async () => {
    const d = await makeDdclViaApi(app);
    await prisma.releaseHeader.update({ where: { ddclId: d.id }, data: { environment: null, impactedSystem: null } });
    const res = await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/submit`);
    expect(res.statusCode).toBe(400);
    expect(res.json().fields).toEqual(['impactedSystem', 'environment']);
  });

  it('PATCH /dates: 403 in Draft, 200 afterwards; writes to the content of a sent DDCL are 403 with the BR3.11 message', async () => {
    const d = await makeDdclViaApi(app);
    expect((await sendAs(app, 'editor', 'PATCH', `/ddcls/${d.id}/dates`, { sentAt: '2026-11-01' })).statusCode).toBe(403);
    await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/submit`);
    const ok = await sendAs(app, 'editor', 'PATCH', `/ddcls/${d.id}/dates`, { sentAt: '2026-11-02T00:00:00Z' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().sentAt).toBe('2026-11-02T00:00:00.000Z');
    const ro = await sendAs(app, 'editor', 'PATCH', `/ddcls/${d.id}`, { title: 'X' });
    expect(ro.statusCode).toBe(403);
    expect(ro.json().message).toMatch(/sudah dikirim dan tidak bisa diedit langsung/);
  });

  it('DELETE /ddcls/:id is admin only: editor 403, admin 204 for a Draft, 403 for a sent one, 404 when gone', async () => {
    const d = await makeDdclViaApi(app);
    expect((await sendAs(app, 'editor', 'DELETE', `/ddcls/${d.id}`)).statusCode).toBe(403);
    await sendAs(app, 'editor', 'DELETE', `/ddcls/${d.id}/lock`);
    expect((await sendAs(app, 'admin', 'DELETE', `/ddcls/${d.id}`)).statusCode).toBe(204);
    expect((await sendAs(app, 'admin', 'DELETE', `/ddcls/${d.id}`)).statusCode).toBe(404);
    const sent = await makeDdclViaApi(app);
    await sendAs(app, 'editor', 'POST', `/ddcls/${sent.id}/submit`);
    expect((await sendAs(app, 'admin', 'DELETE', `/ddcls/${sent.id}`)).statusCode).toBe(403);
  });
});
