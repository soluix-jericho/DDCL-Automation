import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { sendAs } from './api.helpers';
import { forceStatus, makeDdclViaApi, makeU3App, setLockedAt } from './helpers';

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

describe('lock routes (BR3.9)', () => {
  it('another editor gets 409 locked_by_other with holder and expiry; the holder renews with 200 and renewEveryMs', async () => {
    const d = await makeDdclViaApi(app, 'editor');
    const other = await sendAs(app, 'admin', 'POST', `/ddcls/${d.id}/lock`);
    expect(other.statusCode).toBe(409);
    expect(other.json()).toMatchObject({ error: 'locked_by_other', lockedBy: 'editor' });
    expect(typeof other.json().lockExpiresAt).toBe('string');
    const mine = await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/lock`);
    expect(mine.statusCode).toBe(200);
    expect(mine.json()).toMatchObject({ lockedByMe: true, lockedBy: 'editor', renewEveryMs: 300_000 });
  });

  it('release is 204 and idempotent; then another editor can take the lock; an expired lock is free for anyone', async () => {
    const d = await makeDdclViaApi(app, 'editor');
    expect((await sendAs(app, 'editor', 'DELETE', `/ddcls/${d.id}/lock`)).statusCode).toBe(204);
    expect((await sendAs(app, 'editor', 'DELETE', `/ddcls/${d.id}/lock`)).statusCode).toBe(204);
    expect((await sendAs(app, 'admin', 'POST', `/ddcls/${d.id}/lock`)).statusCode).toBe(200);
    expect((await sendAs(app, 'editor', 'DELETE', `/ddcls/${d.id}/lock`)).statusCode).toBe(409);
    await setLockedAt(prisma, d.id, 16);
    expect((await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/lock`)).statusCode).toBe(200);
  });

  it('locking a sent DDCL is 403; viewers cannot lock (403 from the gate); unknown DDCL is 404', async () => {
    const d = await makeDdclViaApi(app, 'editor');
    expect((await sendAs(app, 'viewer', 'POST', `/ddcls/${d.id}/lock`)).statusCode).toBe(403);
    await forceStatus(prisma, d.id, 'Sudah Dikirim');
    const res = await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/lock`);
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toMatch(/tidak bisa diedit/);
    expect((await sendAs(app, 'editor', 'POST', '/ddcls/nope/lock')).statusCode).toBe(404);
  });
});
