import { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRepository } from '../../src/repository';
import { parseListQuery } from '../../src/reportRules';
import { testDatabaseUrl } from '../helpers/db';
import { makeApp } from '../u2/helpers';

/**
 * Load test for the Dashboard list (NFR1.40, NFR1.42, NFR1.44). Seed: 2,000 DDCLs in 1,500 version families
 * (400 families with a second and 100 with a third version), 3 checklist rows each. 20 "users" at once send a mix of the
 * plain list, searches, status and date filters, every sort and pages 2 to 60. The p95 stays under 1,000 ms and the list
 * reads the same number of statements for a 1-row page and a 25-row page. The targets are never relaxed to make a run pass.
 *
 * The test shares the database `ddcl_test` with the other load files, so it neither truncates anything nor leaves rows
 * behind: every row it creates has an id starting with "rl" and is deleted in afterAll.
 */
const USERS = 20;
const ROUNDS = 15;
const P95_LIMIT_MS = 1000;
const FAMILIES = 1500;

let prisma: PrismaClient;
let app: FastifyInstance & { as(role: 'viewer'): { authorization: string }; rawInject: FastifyInstance['inject'] };
const report: Array<[string, number, number]> = [];

const p95 = (samples: number[]) => [...samples].sort((a, b) => a - b)[Math.max(0, Math.ceil(samples.length * 0.95) - 1)] as number;

async function removeSeed(p: PrismaClient): Promise<void> {
  await p.$executeRawUnsafe(`DELETE FROM "ChecklistItem" WHERE "ddclId" LIKE 'rl%'`);
  // A version must go before the version it points at (the foreign keys restrict), so newest first.
  for (let v = 3; v >= 1; v--) await p.$executeRawUnsafe(`DELETE FROM "DdclDocument" WHERE "id" LIKE 'rl%' AND "versionNumber" = ${v}`);
}

/** The production pool size (connection_limit=14 in .env.example), so the test sees the same queueing. */
function pooledPrisma(): PrismaClient {
  const url = new URL(testDatabaseUrl());
  url.searchParams.set('connection_limit', '14');
  return new PrismaClient({ datasources: { db: { url: url.toString() } } });
}

beforeAll(async () => {
  prisma = pooledPrisma();
  await removeSeed(prisma);
  const repo = createRepository(prisma);
  app = (await makeApp(prisma, {}, repo)) as typeof app;
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'admin@example.test' } });
  const exec = (sql: string) => prisma.$executeRawUnsafe(sql);

  // Version 1 of every family: statuses cycle through the four, with the dates each status needs.
  await exec(`INSERT INTO "DdclDocument" ("id","title","status","createdByUserId","familyId","versionNumber","createdAt","sentAt","executedAt","rolledBackAt")
    SELECT 'rl' || g, 'Rilis ' || g,
      (CASE g % 4 WHEN 0 THEN 'Draft' WHEN 1 THEN 'Sudah Dikirim' WHEN 2 THEN 'Tereksekusi' ELSE 'Di-rollback' END)::"DdclStatus",
      '${admin.id}', 'rl' || g, 1,
      (now() AT TIME ZONE 'UTC') - (g || ' hours')::interval,
      CASE WHEN g % 4 = 0 THEN NULL ELSE (now() AT TIME ZONE 'UTC') - (g || ' hours')::interval + interval '1 hour' END,
      CASE WHEN g % 4 >= 2 OR g % 4 = 3 THEN (now() AT TIME ZONE 'UTC') - (g || ' hours')::interval + interval '2 hours' END,
      CASE WHEN g % 4 = 3 THEN (now() AT TIME ZONE 'UTC') - (g || ' hours')::interval + interval '3 hours' END
    FROM generate_series(1, ${FAMILIES}) g`);
  // Newer versions are Drafts: the family row then shows the Draft, as in real use.
  for (const [v, count] of [[2, 400], [3, 100]] as const) {
    await exec(`INSERT INTO "DdclDocument" ("id","title","status","createdByUserId","familyId","versionNumber","parentDdclId","createdAt")
      SELECT 'rl' || g || '_v${v}', 'Rilis ' || g || ' v${v}', 'Draft', '${admin.id}', 'rl' || g, ${v}, ${v === 2 ? `'rl' || g` : `'rl' || g || '_v2'`}, (now() AT TIME ZONE 'UTC') - (g || ' minutes')::interval
      FROM generate_series(1, ${count}) g`);
  }
  await exec(`INSERT INTO "ChecklistItem" ("id","ddclId","order","source","parameterValues","stepSnapshot")
    SELECT 'rlc' || d.id || '_' || o, d.id, o, 'step', '{"host":"srv"}'::jsonb,
      jsonb_build_object('id','lstep','name','Langkah ' || o,'category','Database','kind','forward','columns','[]'::jsonb,'attachments','[]'::jsonb,'pairedRollback','null'::jsonb)
    FROM "DdclDocument" d, generate_series(1, 3) o WHERE d."id" LIKE 'rl%'`);
  await exec('ANALYZE "DdclDocument"');
  await exec('ANALYZE "ChecklistItem"');
});

afterAll(async () => {
  console.info(
    '\nReport list load test (ms): p95\n' + report.map(([label, n, ms]) => `  ${label.padEnd(44)} n=${String(n).padStart(4)}  p95=${ms}`).join('\n'),
  );
  await app?.close();
  await removeSeed(prisma);
  await prisma.$disconnect();
});

/** What one user sends in a round: plain list, search, status, dates, every sort, and a deep page. */
function requests(user: number, round: number): string[] {
  const n = user * ROUNDS + round;
  const page = 2 + (n % 59); // pages 2..60
  return [
    '',
    `?search=rilis%20${1 + (n % 1400)}`,
    `?status=${['Draft', 'SudahDikirim', 'Tereksekusi', 'DiRollback'][n % 4]}`,
    '?dateFrom=2026-01-01&dateTo=2099-12-31',
    '?dateField=sent&dateFrom=2026-01-01',
    `?sortBy=${['createdAt', 'title', 'sentAt', 'status'][n % 4]}&order=${n % 2 ? 'asc' : 'desc'}`,
    `?page=${page}`,
    `?search=rilis&sortBy=title&page=${1 + (n % 10)}`,
  ];
}

describe('Dashboard list under load (NFR1.40, NFR1.42, NFR1.44)', () => {
  it('answers every request with 200 and keeps p95 under 1,000 ms for 20 users at once', async () => {
    const times: number[] = [];
    const codes: number[] = [];
    const user = async (u: number) => {
      for (let r = 0; r < ROUNDS; r++) {
        const query = requests(u, r)[r % 8]!;
        const t = performance.now();
        const res = await app.rawInject({ method: 'GET', url: `/api/v1/ddcls${query}`, headers: app.as('viewer') });
        times.push(performance.now() - t);
        codes.push(res.statusCode);
      }
    };
    await Promise.all(Array.from({ length: USERS }, (_, u) => user(u)));
    const value = p95(times);
    report.push(['GET /ddcls (mixed, 20 users at once)', times.length, Math.round(value)]);
    expect(codes.every((c) => c === 200), `codes: ${[...new Set(codes)].join(',')}`).toBe(true);
    expect(value, `p95 ${Math.round(value)} ms`).toBeLessThan(P95_LIMIT_MS);
  });

  it('answers every sort and a late page one by one within the limit as well', async () => {
    const times: number[] = [];
    for (const sortBy of ['createdAt', 'title', 'sentAt', 'status']) {
      for (const order of ['asc', 'desc']) {
        for (const page of [1, 30, 60]) {
          const t = performance.now();
          const res = await app.rawInject({ method: 'GET', url: `/api/v1/ddcls?sortBy=${sortBy}&order=${order}&page=${page}`, headers: app.as('viewer') });
          times.push(performance.now() - t);
          expect(res.statusCode).toBe(200);
          expect(res.json().items.length, `${sortBy} ${order} page ${page}`).toBeGreaterThan(0);
        }
      }
    }
    const value = p95(times);
    report.push(['GET /ddcls (sorts x pages, one by one)', times.length, Math.round(value)]);
    expect(value, `p95 ${Math.round(value)} ms`).toBeLessThan(P95_LIMIT_MS);
  });

  it('reads the same number of statements for a 1-row page and a 25-row page (NFR1.42)', async () => {
    const queries: string[] = [];
    const url = new URL(testDatabaseUrl());
    const counting = new PrismaClient({ datasources: { db: { url: url.toString() } }, log: [{ emit: 'event', level: 'query' }] });
    (counting as unknown as { $on: (e: string, cb: (x: { query: string }) => void) => void }).$on('query', (e) => queries.push(e.query));
    try {
      const repo = createRepository(counting);
      const reads = async (q: Record<string, string>) => {
        queries.length = 0;
        const page = await repo.listDdcls(parseListQuery(q));
        return { rows: page.items.length, reads: queries.filter((s) => /^\s*(SELECT|WITH)/i.test(s)).length };
      };
      const one = await reads({ search: 'rilis 1499' });
      const many = await reads({});
      expect(one.rows).toBe(1);
      expect(many.rows).toBe(25);
      expect(many.reads).toBe(one.reads);
      expect(many.reads).toBeLessThanOrEqual(5);
    } finally {
      await counting.$disconnect();
    }
  });
});
