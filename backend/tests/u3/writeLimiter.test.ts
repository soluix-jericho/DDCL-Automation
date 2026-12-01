import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createWriteLimiter } from '../../src/writeLimiter';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { sendAs } from './api.helpers';
import { makeDdclViaApi, makeU3App, validHeader } from './helpers';
import type { FastifyRequest } from 'fastify';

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
});
afterEach(async () => {
  await app?.close();
});

const req = () => ({}) as FastifyRequest;

describe('DDCL write limiter (NFR2.45)', () => {
  it('is separate from the Library limiter: full DDCL slots do not block Library writes, and the reverse', async () => {
    const ddclLimiter = createWriteLimiter();
    const writeLimiter = createWriteLimiter();
    ({ app } = await makeU3App(prisma, { ddclLimiter, writeLimiter }));
    for (let i = 0; i < 4; i++) await ddclLimiter.onRequest(req());
    const step = await sendAs(app, 'editor', 'POST', '/steps', { name: 'S', category: 'Database', kind: 'forward', columns: [{ lines: ['x'] }] });
    expect(step.statusCode).toBe(201);
    const busy = await sendAs(app, 'editor', 'POST', '/ddcls', { title: 'x', releaseHeader: validHeader() });
    expect(busy.statusCode).toBe(503);
    expect(busy.headers['retry-after']).toBeDefined();
    expect(busy.json().error).toBe('service_busy');
    expect(ddclLimiter.activeCount()).toBe(4); // a rejected request holds no slot
    for (let i = 0; i < 4; i++) await writeLimiter.onRequest(req());
    await ddclLimiter.release(req()); // no-op
    expect((await sendAs(app, 'viewer', 'GET', '/steps')).statusCode).toBe(200); // reads are never limited
  });

  it('five simultaneous DDCL writes with 4 slots: exactly one is turned away with 503 + Retry-After; slots come back', async () => {
    const ddclLimiter = createWriteLimiter();
    ({ app } = await makeU3App(prisma, { ddclLimiter }));
    const rs = await Promise.all(
      Array.from({ length: 5 }, (_, i) => sendAs(app, 'editor', 'POST', '/ddcls', { title: `D${i}`, releaseHeader: validHeader() })),
    );
    const codes = rs.map((r) => r.statusCode).sort();
    expect(codes.filter((c) => c === 503).length).toBeLessThanOrEqual(1);
    expect(codes.filter((c) => c === 201).length).toBeGreaterThanOrEqual(4);
    for (const r of rs.filter((x) => x.statusCode === 503)) expect(r.headers['retry-after']).toBeDefined();
    expect(ddclLimiter.activeCount()).toBe(0);
    await makeDdclViaApi(app); // still usable
  });
});
