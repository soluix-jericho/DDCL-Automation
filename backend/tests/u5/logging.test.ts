import type { PrismaClient } from '@prisma/client';
import { Writable } from 'node:stream';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { defaultLogger } from '../../src/app';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { getList, makeU5App, seedFamily } from './helpers';

let prisma: PrismaClient;
let app: AuthApp;
let repo: Awaited<ReturnType<typeof makeU5App>>['repo'];
let out = '';

const start = async (report = {}, keepOut = false) => {
  if (!keepOut) out = '';
  const stream = new Writable({
    write(chunk, _e, cb) {
      out += chunk.toString();
      cb();
    },
  });
  ({ app, repo } = await makeU5App(prisma, { logger: { ...defaultLogger, level: 'info', stream } }, report));
};

beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
  await start();
});
afterEach(async () => {
  await app.close();
});

const lines = () => out.split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
const listEvents = () => lines().filter((l) => l.event === 'ddcl.list');

describe('ddcl.list event (NFR3.44, NFR3.45, NFR3.46)', () => {
  it('writes one info line with only the whitelisted fields, and only booleans for the filters', async () => {
    await seedFamily(prisma, { title: 'RAHASIA123 judul' });
    await getList(app, '?search=RAHASIA123&status=Draft&dateFrom=2026-01-01&sortBy=title&page=1');
    const events = listEvents();
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(e.level).toBe('info');
    expect(Object.keys(e).filter((k) => !['level', 'timestamp', 'pid', 'hostname', 'reqId', 'msg', 'time'].includes(k)).sort()).toEqual(
      ['durationMs', 'event', 'hasDate', 'hasSearch', 'hasStatus', 'page', 'rows', 'sortBy', 'status', 'total'].sort(),
    );
    expect(e).toMatchObject({ status: 200, rows: 1, total: 1, hasSearch: true, hasStatus: true, hasDate: true, sortBy: 'title', page: 1 });
    expect(typeof e.durationMs).toBe('number');
  });

  it('reports hasSearch false when the search is empty or only spaces', async () => {
    await getList(app, '?search=%20%20');
    expect(listEvents()[0]).toMatchObject({ hasSearch: false, hasStatus: false, hasDate: false });
  });

  it('never writes the search text, a title or a step name anywhere in the log, on any path', async () => {
    await seedFamily(prisma, { title: 'JUDUL-RAHASIA', versions: [{ steps: ['STEP-RAHASIA'] }] });
    await getList(app, '?search=RAHASIA123'); // 200
    await getList(app, '?search=RAHASIA123&status=bogus'); // 400
    repo.listDdcls = async () => {
      throw new Error('unexpected RAHASIA123');
    };
    await getList(app, '?search=RAHASIA123'); // 500
    await app.close();
    await start({ statementTimeoutMs: 1, txTimeoutMs: 3000 }, true);
    await prisma.$executeRawUnsafe(
      `INSERT INTO "DdclDocument" ("id","title","status","familyId","versionNumber") SELECT 'bulk' || g, 'Judul ' || g, 'Draft', 'bulk' || g, 1 FROM generate_series(1, 40000) g`,
    );
    const slow = await getList(app, '?search=RAHASIA123'); // 503
    expect(listEvents().map((e) => e.status)).toEqual([200, 400, 500, 503]);
    expect(slow.statusCode).toBe(503);
    expect(out).not.toMatch(/RAHASIA/);
    expect(out).not.toMatch(/search=/);
  });

  it('writes the path without its query string on the request log lines', async () => {
    await getList(app, '?search=RAHASIA123&page=2');
    const req = lines().find((l) => l.req && (l.req as { url?: string }).url);
    expect((req?.req as { url: string }).url).toBe('/api/v1/ddcls');
  });

  it('uses the warn level when the list takes more than 2000 ms', async () => {
    repo.listDdcls = () => new Promise((resolve) => setTimeout(() => resolve({ items: [], total: 0, page: 1, pageSize: 25 }), 2100));
    await getList(app);
    const e = listEvents()[0]!;
    expect(e.level).toBe('warn');
    expect(e.durationMs as number).toBeGreaterThan(2000);
  });

  it('uses the error level with an errorClass for a database failure and an unexpected one, and logs the 400 as info', async () => {
    await getList(app, '?page=0');
    expect(listEvents()[0]).toMatchObject({ level: 'info', status: 400 });
    repo.listDdcls = async () => {
      throw new Error('boom');
    };
    await getList(app);
    expect(listEvents()[1]!).toMatchObject({ level: 'error', status: 500, errorClass: 'unexpected' });
    expect(Object.keys(listEvents()[1]!)).not.toContain('rows');
  });

  it('logs a query timeout as an error line with errorClass report-timeout', async () => {
    await app.close();
    await start({ statementTimeoutMs: 1, txTimeoutMs: 3000 });
    await prisma.$executeRawUnsafe(
      `INSERT INTO "DdclDocument" ("id","title","status","familyId","versionNumber") SELECT 'bulk' || g, 'Judul ' || g, 'Draft', 'bulk' || g, 1 FROM generate_series(1, 40000) g`,
    );
    await getList(app, '?sortBy=title');
    expect(listEvents()[0]).toMatchObject({ level: 'error', status: 503, errorClass: 'report-timeout' });
    expect(lines().filter((l) => l.event === 'write_busy')).toHaveLength(0);
  });
});
