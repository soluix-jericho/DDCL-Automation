import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPrisma, testDatabaseUrl } from '../helpers/db';

let prisma: PrismaClient;
beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('U5 data model (NFR4.42)', () => {
  it('has an index on DdclDocument.createdAt and one on DdclDocument.status', async () => {
    const rows = await prisma.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
      SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'DdclDocument'`;
    const byName = new Map(rows.map((r) => [r.indexname, r.indexdef]));
    expect(byName.get('DdclDocument_createdAt_idx')).toMatch(/\("createdAt"\)/);
    expect(byName.get('DdclDocument_status_idx')).toMatch(/\(status\)|\("status"\)/);
  });

  it('does not index sentAt (NFR Design Q3)', async () => {
    const rows = await prisma.$queryRaw<Array<{ indexdef: string }>>`
      SELECT indexdef FROM pg_indexes WHERE tablename = 'DdclDocument'`;
    expect(rows.some((r) => /"sentAt"/.test(r.indexdef))).toBe(false);
  });

  it('has no drift between schema.prisma and the migrated database', () => {
    // --exit-code: 0 = identical, 2 = differences (execFileSync throws on non-zero).
    const out = execFileSync(
      'npx',
      ['prisma', 'migrate', 'diff', '--from-url', testDatabaseUrl(), '--to-schema-datamodel', path.resolve(__dirname, '../../prisma/schema.prisma'), '--exit-code'],
      { encoding: 'utf8' },
    );
    expect(out).toMatch(/No difference detected/i);
  });
});
