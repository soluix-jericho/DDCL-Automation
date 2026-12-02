import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { testDatabaseUrl } from '../helpers/db';

const MIGRATIONS = path.resolve(__dirname, '../../prisma/migrations');
const U3 = '20261201000000_u3_ddcl_composition';
const U5 = '20261202000000_u5_portal_reporting';

/** psql runs the migration files as written (they hold multi-statement SQL that Prisma's raw API refuses). */
function psql(url: string, args: string[]): string {
  return execFileSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-q', '-t', '-A', ...args], { encoding: 'utf8' });
}

const base = new URL(testDatabaseUrl());
base.search = '';
const scratchName = `${base.pathname.slice(1)}_mig5`;
const admin = new URL(base);
admin.pathname = '/postgres';
const scratch = new URL(base);
scratch.pathname = `/${scratchName}`;

afterAll(async () => {
  const p = new PrismaClient({ datasources: { db: { url: admin.toString() } } });
  try {
    await p.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
  } finally {
    await p.$disconnect();
  }
});

const indexes = (): string[] =>
  psql(scratch.toString(), ['-c', `SELECT indexname FROM pg_indexes WHERE tablename = 'DdclDocument' ORDER BY 1`])
    .split('\n')
    .filter(Boolean);

describe('migration 20261202000000_u5_portal_reporting on a U3-era database (NFR4.42, NFR5.40)', () => {
  it('adds the two indexes and leaves the rows exactly as they were', async () => {
    psql(admin.toString(), ['-c', `DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`]);
    psql(admin.toString(), ['-c', `CREATE DATABASE "${scratchName}"`]);

    // The state a real installation is in before U5: every migration up to and including U3.
    const earlier = readdirSync(MIGRATIONS, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name <= U3)
      .map((d) => d.name)
      .sort();
    expect(earlier.at(-1)).toBe(U3);
    for (const dir of earlier) psql(scratch.toString(), ['-f', path.join(MIGRATIONS, dir, 'migration.sql')]);

    // Rows of the U3 shape: a two-version family, a header and checklist rows.
    psql(scratch.toString(), [
      '-c',
      `INSERT INTO "DdclDocument" ("id","title","status","familyId","versionNumber","createdAt","sentAt")
         VALUES ('a','Satu','Sudah Dikirim','a',1,'2026-11-01','2026-11-02'), ('b','Satu v2','Draft','a',2,'2026-11-03',NULL), ('c','Dua','Draft','c',1,'2026-11-04',NULL);
       INSERT INTO "ChecklistItem" ("id","ddclId","stepSnapshot","order") VALUES ('i1','a','{"name":"Step A"}',1), ('i2','b','{"name":"Step B"}',1);`,
    ]);
    expect(indexes()).not.toContain('DdclDocument_createdAt_idx');
    const before = psql(scratch.toString(), [
      '-c',
      `SELECT "id","title","status","familyId","versionNumber","createdAt","sentAt" FROM "DdclDocument" ORDER BY 1`,
    ]);
    const itemsBefore = psql(scratch.toString(), ['-c', `SELECT "id","ddclId","stepSnapshot"::text FROM "ChecklistItem" ORDER BY 1`]);

    psql(scratch.toString(), ['-f', path.join(MIGRATIONS, U5, 'migration.sql')]);

    expect(indexes()).toEqual(expect.arrayContaining(['DdclDocument_createdAt_idx', 'DdclDocument_status_idx']));
    expect(
      psql(scratch.toString(), ['-c', `SELECT "id","title","status","familyId","versionNumber","createdAt","sentAt" FROM "DdclDocument" ORDER BY 1`]),
    ).toBe(before);
    expect(psql(scratch.toString(), ['-c', `SELECT "id","ddclId","stepSnapshot"::text FROM "ChecklistItem" ORDER BY 1`])).toBe(itemsBefore);
    expect(before.split('\n').filter(Boolean)).toHaveLength(3);
  });

  it('is only CREATE INDEX: no column, table or data statement', () => {
    const sql = readFileSync(path.join(MIGRATIONS, U5, 'migration.sql'), 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '' && !l.trim().startsWith('--'))
      .join(' ');
    const statements = sql.split(';').map((s) => s.trim()).filter(Boolean);
    expect(statements).toHaveLength(2);
    for (const s of statements) expect(s).toMatch(/^CREATE INDEX /);
  });
});
