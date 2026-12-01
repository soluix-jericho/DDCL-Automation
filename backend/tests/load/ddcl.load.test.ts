import type { PrismaClient } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import { performance } from 'node:perf_hooks';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertLock } from '../../src/lockService';
import { createRepository, Repository } from '../../src/repository';
import { createTestPrisma, truncateAll } from '../helpers/db';
import { makeApp, seedStep, seedRollback } from '../u2/helpers';
import { makeBundle } from '../u3/helpers';

/**
 * Load test for DDCL composition (NFR1.30-NFR1.34). Seed: 2,000 DDCLs (20 of them with 200 checklist and 200 rollback rows).
 * Typical: 20 "users" working at once in waves of 4 writes (the limiter's size), p95 of reading and saving one row under 2 s,
 * new version and bundle install under 3 s, the lock check at most 50 ms, and no 503 while at most 4 writes are in flight.
 * Worst case: a DDCL with 200 + 200 rows of about 50 KB of values each must be read, copied into a new version and have a
 * bundle installed in under 10 s, without errors. The targets are never relaxed to make a run pass; if the worst case fails,
 * the NFR2.41 limits are lowered as a recorded change instead.
 */
const WAVE = 4;
const P95_LIMIT_MS = 2000;
const HEAVY_LIMIT_MS = 3000;
const LOCK_LIMIT_MS = 50;
const WORST_LIMIT_MS = 10_000;

let prisma: PrismaClient;
let app: FastifyInstance & { users: Record<'viewer' | 'editor' | 'admin', { id: string }> };
let repo: Repository;
let adminId: string;
const report: Array<[string, number, number]> = [];

const p95 = (samples: number[]) => [...samples].sort((a, b) => a - b)[Math.max(0, Math.ceil(samples.length * 0.95) - 1)] as number;

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = performance.now();
  const result = await fn();
  return [result, performance.now() - t];
}

/** Runs `calls` in waves of WAVE at once; returns every latency and every status code. */
async function waves(calls: Array<() => Promise<{ statusCode: number }>>) {
  const times: number[] = [];
  const codes: number[] = [];
  for (let i = 0; i < calls.length; i += WAVE) {
    const batch = await Promise.all(calls.slice(i, i + WAVE).map((c) => timed(c)));
    for (const [res, ms] of batch) {
      times.push(ms);
      codes.push(res.statusCode);
    }
  }
  return { times, codes };
}

function check(label: string, times: number[], limit: number) {
  const v = p95(times);
  report.push([label, times.length, Math.round(v)]);
  expect(v, `${label}: p95 ${Math.round(v)} ms`).toBeLessThan(limit);
}

const SNAPSHOT = `jsonb_build_object('id','lstep','name','Load step','category','Database','kind','forward',
  'columns', jsonb_build_array(jsonb_build_object('label','K','lines',jsonb_build_array('langkah {host}'))),
  'attachments','[]'::jsonb,'pairedRollback','null'::jsonb)`;

beforeAll(async () => {
  prisma = createTestPrisma();
  await truncateAll(prisma);
  repo = createRepository(prisma);
  app = (await makeApp(prisma, {}, repo)) as typeof app;
  adminId = app.users.admin.id;
  const exec = (sql: string) => prisma.$executeRawUnsafe(sql);

  await exec(`INSERT INTO "DdclDocument" ("id","title","status","createdByUserId","familyId","versionNumber","lockedByUserId","lockedAt")
    SELECT 'ld' || g, 'DDCL ' || g, 'Draft', '${adminId}', 'ld' || g, 1, '${adminId}', (now() AT TIME ZONE 'UTC') FROM generate_series(1, 2000) g`);
  await exec(`INSERT INTO "ReleaseHeader" ("id","ddclId","date","startDate","impactedSystem","environment","phaseRelease","releaseObjective")
    SELECT 'lh' || g, 'ld' || g, now()::date, now()::date, 'CES', 'PROD', 'P1', 'Uji beban' FROM generate_series(1, 2000) g`);
  // Most DDCLs: 5 rows each; the first 20: 200 checklist rows and 200 rollback rows with small values.
  await exec(`INSERT INTO "ChecklistItem" ("id","ddclId","order","source","parameterValues","stepSnapshot")
    SELECT 'lci' || d || '_' || o, 'ld' || d, o, 'step', jsonb_build_object('host', 'srv-' || o), ${SNAPSHOT}
    FROM generate_series(1, 2000) d, generate_series(1, 5) o WHERE d > 20`);
  await exec(`INSERT INTO "ChecklistItem" ("id","ddclId","order","source","parameterValues","stepSnapshot")
    SELECT 'lci' || d || '_' || o, 'ld' || d, o, 'step', jsonb_build_object('host', 'srv-' || o), ${SNAPSHOT}
    FROM generate_series(1, 20) d, generate_series(1, 200) o`);
  await exec(`INSERT INTO "RollbackItem" ("id","ddclId","order","source","parameterValues","stepSnapshot")
    SELECT 'lri' || d || '_' || o, 'ld' || d, o, 'bundle', jsonb_build_object('host', 'srv-' || o), ${SNAPSHOT}
    FROM generate_series(1, 20) d, generate_series(1, 200) o`);
  await exec('ANALYZE');
});

afterAll(async () => {
  console.info(
    '\nDDCL load test (ms): p95\n' + report.map(([label, n, ms]) => `  ${label.padEnd(52)} n=${String(n).padStart(3)}  p95=${ms}`).join('\n'),
  );
  await app?.close();
  await truncateAll(prisma);
  await prisma.$disconnect();
});

describe('DDCL load, typical (2,000 DDCLs, 20 users, waves of 4 writes)', () => {
  it('reads a DDCL of 200 + 200 rows and saves one row within 2 s (NFR1.30, NFR1.32); no 503 within the limiter size', async () => {
    const reads = await waves(Array.from({ length: 40 }, (_, i) => () => app.inject({ method: 'GET', url: `/api/v1/ddcls/ld${(i % 20) + 1}` })));
    expect(reads.codes.every((c) => c === 200)).toBe(true);
    check('GET /ddcls/:id (200 + 200 rows)', reads.times, P95_LIMIT_MS);

    const saves = await waves(
      Array.from({ length: 40 }, (_, i) => () =>
        app.inject({ method: 'PATCH', url: `/api/v1/ddcls/ld${(i % 20) + 1}/checklist-items/lci${(i % 20) + 1}_${(i % 200) + 1}`, payload: { parameterValues: { host: `baru-${i}` } } }),
      ),
    );
    expect(saves.codes.every((c) => c === 200), `codes: ${saves.codes.join(',')}`).toBe(true);
    check('PATCH checklist row (values), waves of 4', saves.times, P95_LIMIT_MS);
  });

  it('creates a new version and installs a bundle within 3 s (NFR1.31)', async () => {
    const forward = await Promise.all(['A', 'B', 'C'].map((n) => seedStep(repo, { name: `Beban ${n}` })));
    const rollback = await Promise.all(['X', 'Y'].map((n) => seedRollback(repo, `Beban undo ${n}`)));
    const bundle = await makeBundle(repo, forward.map((s) => s.id), rollback.map((s) => s.id), 'Paket beban');
    const installs = await waves(
      Array.from({ length: 20 }, (_, i) => () => app.inject({ method: 'POST', url: `/api/v1/ddcls/ld${100 + i}/bundle-items`, payload: { bundleId: bundle.id } })),
    );
    expect(installs.codes.every((c) => c === 201), `codes: ${installs.codes.join(',')}`).toBe(true);
    check('POST bundle-items (3 + 2 members)', installs.times, HEAVY_LIMIT_MS);

    await prisma.$executeRawUnsafe(
      `UPDATE "DdclDocument" SET "status" = 'Sudah Dikirim'::"DdclStatus", "sentAt" = now() AT TIME ZONE 'UTC', "lockedByUserId" = NULL, "lockedAt" = NULL WHERE "id" IN (${Array.from({ length: 20 }, (_, i) => `'ld${i + 1}'`).join(',')})`,
    );
    const versions = await waves(Array.from({ length: 20 }, (_, i) => () => app.inject({ method: 'POST', url: `/api/v1/ddcls/ld${i + 1}/versions` })));
    expect(versions.codes.every((c) => c === 201), `codes: ${versions.codes.join(',')}`).toBe(true);
    check('POST versions (200 + 200 rows copied)', versions.times, HEAVY_LIMIT_MS);
  });

  it('the lock check adds at most 50 ms (NFR1.33)', async () => {
    const times: number[] = [];
    for (let i = 0; i < 60; i++) {
      const [, ms] = await timed(() => prisma.$transaction((tx) => assertLock(tx, `ld${300 + i}`, adminId, 15)));
      times.push(ms);
    }
    check('assertLock (select for update + renew)', times, LOCK_LIMIT_MS);
  });
});

describe('DDCL load, worst case (200 + 200 rows of about 50 KB of values; NFR1.34)', () => {
  const worstValue = 'w'.repeat(49_000);

  beforeAll(async () => {
    const exec = (sql: string) => prisma.$executeRawUnsafe(sql);
    // Two heavy DDCLs: one sent (to read and to copy), one Draft with 195 + 195 rows (room for a bundle of 5 + 5).
    await exec(`INSERT INTO "DdclDocument" ("id","title","status","createdByUserId","familyId","versionNumber","sentAt")
      VALUES ('worst1','Terburuk 1','Sudah Dikirim','${adminId}','worst1',1, now() AT TIME ZONE 'UTC')`);
    await exec(`INSERT INTO "DdclDocument" ("id","title","status","createdByUserId","familyId","versionNumber","lockedByUserId","lockedAt")
      VALUES ('worst2','Terburuk 2','Draft','${adminId}','worst2',1,'${adminId}', now() AT TIME ZONE 'UTC')`);
    for (const [id, n] of [['worst1', 200], ['worst2', 195]] as const) {
      await exec(`INSERT INTO "ReleaseHeader" ("id","ddclId","date","startDate","impactedSystem","environment","phaseRelease","releaseObjective")
        VALUES ('h${id}','${id}', now()::date, now()::date,'CES','PROD','P1','Uji')`);
      await exec(`INSERT INTO "ChecklistItem" ("id","ddclId","order","source","parameterValues","stepSnapshot")
        SELECT '${id}c' || o, '${id}', o, 'step', jsonb_build_object('host', '${worstValue}'), ${SNAPSHOT} FROM generate_series(1, ${n}) o`);
      await exec(`INSERT INTO "RollbackItem" ("id","ddclId","order","source","parameterValues","stepSnapshot")
        SELECT '${id}r' || o, '${id}', o, 'bundle', jsonb_build_object('host', '${worstValue}'), ${SNAPSHOT} FROM generate_series(1, ${n}) o`);
    }
  });

  it('reads, copies into a new version and installs a bundle, each under 10 s and without error', async () => {
    const [read, readMs] = await timed(() => app.inject({ method: 'GET', url: '/api/v1/ddcls/worst1' }));
    expect(read.statusCode).toBe(200);
    expect(read.json().checklistItems).toHaveLength(200);
    report.push(['WORST GET (200 + 200 x ~50 KB)', 1, Math.round(readMs)]);
    expect(readMs).toBeLessThan(WORST_LIMIT_MS);

    const [version, versionMs] = await timed(() => app.inject({ method: 'POST', url: '/api/v1/ddcls/worst1/versions' }));
    expect(version.statusCode).toBe(201);
    report.push(['WORST POST versions (copy 400 rows)', 1, Math.round(versionMs)]);
    expect(versionMs).toBeLessThan(WORST_LIMIT_MS);

    const f = await Promise.all(Array.from({ length: 5 }, (_, i) => seedStep(repo, { name: `Terburuk F${i}` })));
    const r = await Promise.all(Array.from({ length: 5 }, (_, i) => seedRollback(repo, `Terburuk R${i}`)));
    const bundle = await makeBundle(repo, f.map((s) => s.id), r.map((s) => s.id), 'Paket terburuk');
    const [install, installMs] = await timed(() => app.inject({ method: 'POST', url: '/api/v1/ddcls/worst2/bundle-items', payload: { bundleId: bundle.id } }));
    expect(install.statusCode).toBe(201);
    report.push(['WORST POST bundle-items (into 195 + 195)', 1, Math.round(installMs)]);
    expect(installMs).toBeLessThan(WORST_LIMIT_MS);
  });
});
