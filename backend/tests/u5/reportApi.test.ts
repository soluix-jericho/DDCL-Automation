import type { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createReportRepository } from '../../src/reportRepository';
import { createTestPrisma, createUnreachablePrisma, truncateAll } from '../helpers/db';
import { makeUser, type AuthApp } from '../u4/helpers';
import { getList, makeU5App, seedFamily } from './helpers';

let prisma: PrismaClient;
let app: AuthApp;
let repo: Awaited<ReturnType<typeof makeU5App>>['repo'];

beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
  ({ app, repo } = await makeU5App(prisma));
});
afterEach(async () => {
  await app.close();
});

const ROW_KEYS = ['createdAt', 'createdByName', 'familyId', 'id', 'sentAt', 'status', 'stepCount', 'stepNames', 'title', 'versionNumber', 'versions'];

describe('GET /api/v1/ddcls: response (BR5.1, NFR2.63, NFR2.64)', () => {
  it('returns { items, total, page, pageSize } with exactly the whitelisted row fields and no-store', async () => {
    const creator = await makeUser(prisma, { name: 'Dewi', email: 'dewi-rahasia@example.test' });
    const [v1, v2] = await seedFamily(prisma, { title: 'Rilis', versions: [{ status: 'SudahDikirim', creatorId: creator.id }, { steps: ['Langkah A'], creatorId: creator.id }] });
    await prisma.ddclDocument.update({ where: { id: v2 }, data: { lockedByUserId: creator.id, lockedAt: new Date() } });
    const res = await getList(app);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
    expect(body).toMatchObject({ total: 1, page: 1, pageSize: 25 });
    expect(Object.keys(body.items[0]).sort()).toEqual(ROW_KEYS);
    expect(Object.keys(body.items[0].versions[0]).sort()).toEqual(['id', 'status', 'title', 'versionNumber']);
    expect(body.items[0]).toMatchObject({ id: v2, familyId: v1, createdByName: 'Dewi', stepCount: 1, stepNames: ['Langkah A'] });
    expect(res.body).not.toMatch(/dewi-rahasia|passwordHash|parameterValues|NILAI-RAHASIA|lockedBy|lockedAt|"email"/);
  });

  it('answers an empty list as 200 with total 0', async () => {
    expect((await getList(app)).json()).toEqual({ items: [], total: 0, page: 1, pageSize: 25 });
  });

  it('answers a page past the end as 200 with no items and the real total', async () => {
    await seedFamily(prisma, { title: 'Satu' });
    expect((await getList(app, '?page=7')).json()).toEqual({ items: [], total: 1, page: 7, pageSize: 25 });
  });

  it('uses the first value of a repeated parameter and ignores parameters it does not know', async () => {
    await seedFamily(prisma, { title: 'Draf' });
    await seedFamily(prisma, { title: 'Kirim', versions: [{ status: 'SudahDikirim' }] });
    const res = await getList(app, '?status=Draft&status=SudahDikirim&beta=1&search=&page=1&page=zzz');
    expect(res.statusCode).toBe(200);
    expect(res.json().items.map((i: { title: string }) => i.title)).toEqual(['Draf']);
  });

  it('accepts a URL of exactly 2048 characters and refuses 2049 with a 400', async () => {
    const make = (len: number) => {
      const head = '/api/v1/ddcls?x=';
      return head + 'a'.repeat(len - head.length);
    };
    expect(make(2048)).toHaveLength(2048);
    const ok = await app.rawInject({ method: 'GET', url: make(2048), headers: app.as('viewer') });
    expect(ok.statusCode).toBe(200);
    const tooLong = await app.rawInject({ method: 'GET', url: make(2049), headers: app.as('viewer') });
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json().error).toBe('validation_error');
  });
});

describe('GET /api/v1/ddcls: access (BR5.11, NFR2.60)', () => {
  it('is 401 without a session, also for a URL over 2 KB (the session check comes first)', async () => {
    expect((await app.rawInject({ method: 'GET', url: '/api/v1/ddcls' })).statusCode).toBe(401);
    expect((await app.rawInject({ method: 'GET', url: `/api/v1/ddcls?x=${'a'.repeat(3000)}` })).statusCode).toBe(401);
  });

  it('is open to viewer, editor and admin, and shows every DDCL to all of them', async () => {
    await seedFamily(prisma, { title: 'Milik siapa saja' });
    for (const role of ['viewer', 'editor', 'admin'] as const) {
      const res = await getList(app, '', role);
      expect(res.statusCode, role).toBe(200);
      expect(res.json().total, role).toBe(1);
    }
  });
});

describe('GET /api/v1/ddcls: validation (BR5.15)', () => {
  it('collects every bad field into one 400 validation_error without echoing the values', async () => {
    const res = await getList(app, '?status=RAHASIA123&dateFrom=nope&page=0&sortBy=x&order=y&dateField=z&dateTo=2026-02-30');
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.error).toBe('validation_error');
    expect([...body.fields].sort()).toEqual(['dateField', 'dateFrom', 'dateTo', 'order', 'page', 'sortBy', 'status']);
    expect(res.body).not.toMatch(/RAHASIA123/);
  });

  it('rejects a search of 201 characters and a dateFrom after dateTo', async () => {
    expect((await getList(app, `?search=${'a'.repeat(201)}`)).json().fields).toEqual(['search']);
    expect((await getList(app, '?dateFrom=2026-11-10&dateTo=2026-11-01')).json().fields).toEqual(['dateFrom']);
  });
});

describe('GET /api/v1/ddcls: failures (NFR3.42, NFR2.66)', () => {
  it('answers 503 service_busy with Retry-After when the query passes its time limit', async () => {
    await app.close();
    ({ app } = await makeU5App(prisma, {}, { statementTimeoutMs: 1, txTimeoutMs: 3000 }));
    // Enough rows that the newest-version scan cannot finish in 1 ms.
    await prisma.$executeRawUnsafe(
      `INSERT INTO "DdclDocument" ("id","title","status","familyId","versionNumber","createdAt")
       SELECT 'bulk' || g, 'Judul ' || g, 'Draft', 'bulk' || g, 1, now() - (g || ' seconds')::interval FROM generate_series(1, 40000) g`,
    );
    const res = await getList(app, '?search=judul&sortBy=title');
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe('service_busy');
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('answers 503 service_busy when the database cannot be reached', async () => {
    const dead = createUnreachablePrisma();
    try {
      repo.listDdcls = createReportRepository(dead, { report: { timezone: 'Asia/Jakarta', statementTimeoutMs: 5000, txTimeoutMs: 6000 } }).listDdcls;
      const res = await getList(app);
      expect(res.statusCode).toBe(503);
      expect(res.json()).toMatchObject({ error: 'service_busy' });
      expect(res.headers['retry-after']).toBeDefined();
    } finally {
      await dead.$disconnect();
    }
  });

  it('answers an unexpected failure as a generic 500 that carries nothing of the cause', async () => {
    repo.listDdcls = async () => {
      throw new Error('SELECT secret FROM boom RAHASIA123');
    };
    const res = await getList(app, '?search=RAHASIA123');
    expect(res.statusCode).toBe(500);
    expect(res.json().error).toBe('internal_error');
    expect(res.body).not.toMatch(/boom|SELECT|RAHASIA123/);
  });
});
