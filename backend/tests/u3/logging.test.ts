import type { PrismaClient } from '@prisma/client';
import { Writable } from 'node:stream';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defaultLogger } from '../../src/app';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { sendAs } from './api.helpers';
import { makeDdclViaApi, makeU3App } from './helpers';

let prisma: PrismaClient;
let app: AuthApp;
let out = '';
beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
  out = '';
  const stream = new Writable({
    write(chunk, _e, cb) {
      out += chunk.toString();
      cb();
    },
  });
  ({ app } = await makeU3App(prisma, { logger: { ...defaultLogger, level: 'info', stream } }));
});
afterEach(async () => {
  await app.close();
});

const events = () => out.split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => l.event);

describe('DdclEventLog through the API (NFR3.40, NFR2.43)', () => {
  it('logs the lifecycle events with ids and statuses, and never header text, values or dates', async () => {
    const d = await makeDdclViaApi(app, 'editor', 'JUDUL-RAHASIA', { releaseObjective: 'TUJUAN-RAHASIA' });
    await sendAs(app, 'editor', 'DELETE', `/ddcls/${d.id}/lock`);
    await sendAs(app, 'admin', 'POST', `/ddcls/${d.id}/lock`);
    await sendAs(app, 'editor', 'POST', `/ddcls/${d.id}/lock`); // conflict
    await sendAs(app, 'admin', 'POST', `/ddcls/${d.id}/submit`);
    await sendAs(app, 'admin', 'PATCH', `/ddcls/${d.id}`, { title: 'baru' }); // read-only
    await sendAs(app, 'admin', 'PATCH', `/ddcls/${d.id}/dates`, { sentAt: '2026-11-03T00:00:00Z' });
    await sendAs(app, 'admin', 'POST', `/ddcls/${d.id}/versions`);
    await sendAs(app, 'admin', 'POST', `/ddcls/${d.id}/versions`); // newer exists
    const names = events().map((e) => e.event);
    for (const expected of ['lock_acquired', 'lock_released', 'lock_conflict', 'status_changed', 'readonly_write_rejected', 'dates_changed', 'version_created', 'newer_version_exists']) {
      expect(names, expected).toContain(expected);
    }
    const status = events().find((e) => e.event === 'status_changed');
    expect(status).toMatchObject({ ddclId: d.id, fromStatus: 'Draft', toStatus: 'Sudah Dikirim' });
    const dates = events().find((e) => e.event === 'dates_changed');
    expect(dates?.fields).toEqual(['sentAt']);
    expect(out).not.toMatch(/JUDUL-RAHASIA|TUJUAN-RAHASIA|2026-11-03/);
  });

  it('logs write_busy at warn level when the limiter turns a request away', async () => {
    const { createWriteLimiter } = await import('../../src/writeLimiter');
    await app.close();
    const limiter = createWriteLimiter(0);
    const stream = new Writable({ write(chunk, _e, cb) { out += chunk.toString(); cb(); } });
    ({ app } = await makeU3App(prisma, { ddclLimiter: limiter, logger: { ...defaultLogger, level: 'info', stream } }));
    const res = await sendAs(app, 'editor', 'POST', '/ddcls', { title: 'x' });
    expect(res.statusCode).toBe(503);
    expect(events().find((e) => e.event === 'write_busy')).toMatchObject({ reason: 'write-limit' });
  });
});
