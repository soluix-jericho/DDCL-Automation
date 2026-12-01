import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { sendAs } from './api.helpers';
import { makeDdclViaApi, makeU3App } from './helpers';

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

describe('POST /ddcls/:id/versions (BR3.14, BR3.15)', () => {
  it('403 from a Draft, 201 from a sent DDCL with v2 and the version list, 409 with the latest id from the old one', async () => {
    const d = await makeDdclViaApi(app, 'editor', 'DDCL BCAS PROD 202611');
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/versions`)).statusCode).toBe(403);
    await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/submit`);
    const v2 = await sendAs(app, 'admin', 'POST', `/ddcls/${d.id}/versions`);
    expect(v2.statusCode).toBe(201);
    expect(v2.json()).toMatchObject({ title: 'DDCL BCAS PROD 202611 v2', versionNumber: 2, status: 'Draft', parentDdclId: d.id });
    expect(v2.json().versions.map((v: { versionNumber: number }) => v.versionNumber)).toEqual([1, 2]);
    const again = await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/versions`);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: 'newer_version_exists', latestId: v2.json().id });
    // the old version still lists the whole family
    expect((await sendAs(app, 'viewer', 'GET', `/ddcls/${d.id}`)).json().versions).toHaveLength(2);
  });

  it('a viewer cannot create a version (403 from the gate)', async () => {
    const d = await makeDdclViaApi(app);
    expect((await sendAs(app, 'viewer', 'POST', `/ddcls/${d.id}/versions`)).statusCode).toBe(403);
  });
});
