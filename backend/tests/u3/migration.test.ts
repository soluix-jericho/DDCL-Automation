import type { PrismaClient } from '@prisma/client';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestPrisma } from '../helpers/db';

const SQL = readFileSync(path.join(__dirname, '../../prisma/migrations/20261201000000_u3_ddcl_composition/migration.sql'), 'utf8');

let prisma: PrismaClient;
beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});

class Undo extends Error {}

/**
 * The U3 migration on a table with rows of the pre-U3 shape. The migration already ran on the test database, so
 * the new objects are removed (inside a transaction that is rolled back at the end) and the migration file is applied
 * again over old-shaped rows. Rolling back also proves that a failing migration leaves nothing behind.
 */
async function withOldShape(fn: (tx: PrismaClient) => Promise<void>) {
  await expect(
    prisma.$transaction(async (tx) => {
      const t = tx as unknown as PrismaClient;
      await t.$executeRawUnsafe('TRUNCATE TABLE "RollbackItem", "ChecklistItem", "ReleaseHeader", "DdclDocument" CASCADE');
      await t.$executeRawUnsafe('DROP TABLE "RollbackItem"');
      await t.$executeRawUnsafe('ALTER TABLE "ChecklistItem" DROP COLUMN "source"');
      await t.$executeRawUnsafe('DROP TYPE "ItemSource"');
      await t.$executeRawUnsafe(
        'ALTER TABLE "DdclDocument" DROP CONSTRAINT "DdclDocument_status_dates", DROP CONSTRAINT "DdclDocument_parent_not_self", DROP CONSTRAINT "DdclDocument_dates_ordered", DROP CONSTRAINT "DdclDocument_lock_pair", DROP CONSTRAINT "DdclDocument_familyId_fkey", DROP CONSTRAINT "DdclDocument_parentDdclId_fkey", DROP CONSTRAINT "DdclDocument_lockedByUserId_fkey"',
      );
      await t.$executeRawUnsafe('DROP INDEX "DdclDocument_familyId_versionNumber_key"');
      await t.$executeRawUnsafe('DROP INDEX "DdclDocument_parentDdclId_idx"');
      await t.$executeRawUnsafe('DROP INDEX "ChecklistItem_ddclId_idx"');
      await t.$executeRawUnsafe(
        'ALTER TABLE "DdclDocument" DROP COLUMN "familyId", DROP COLUMN "versionNumber", DROP COLUMN "parentDdclId", DROP COLUMN "sentAt", DROP COLUMN "executedAt", DROP COLUMN "rolledBackAt", DROP COLUMN "rollbackNote", DROP COLUMN "lockedByUserId", DROP COLUMN "lockedAt"',
      );
      await fn(t);
      throw new Undo();
    }),
  ).rejects.toSatisfy((e: unknown) => {
    if (!(e instanceof Undo)) console.error('migration test setup failed:', e);
    return e instanceof Undo;
  });
}

describe('migration 20261201000000_u3_ddcl_composition (BR3.18)', () => {
  it('fills familyId, versionNumber and sentAt on rows of the old shape without losing data', async () => {
    await withOldShape(async (t) => {
      await t.$executeRawUnsafe(`INSERT INTO "DdclDocument" ("id","title","status","createdAt") VALUES ('a','Lama','Draft','2026-10-01'),('b','Terkirim','Sudah Dikirim','2026-10-02')`);
      // The migration file is a multi-statement script; run it statement by statement inside the same transaction.
      for (const stmt of SQL.split(/;\s*\n/).map((x) => x.replace(/^(--.*\n)+/gm, '').trim()).filter((x) => x && !x.startsWith('ALTER TYPE'))) {
        // (the enum labels cannot be removed again, so their ADD VALUE statements are not replayed)
        await t.$executeRawUnsafe(stmt);
      }
      const rows = await t.$queryRawUnsafe<Array<Record<string, unknown>>>(
        `SELECT "id","title","familyId","versionNumber","sentAt","lockedByUserId" FROM "DdclDocument" ORDER BY "id"`,
      );
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ id: 'a', title: 'Lama', familyId: 'a', versionNumber: 1, lockedByUserId: null, sentAt: null });
      expect(rows[1]).toMatchObject({ id: 'b', familyId: 'b', versionNumber: 1 });
      expect(rows[1]?.sentAt).toEqual(new Date('2026-10-02T00:00:00Z'));
    });
  });

  it('leaves nothing behind when a statement fails midway (one transaction)', async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('ALTER TABLE "ChecklistItem" ADD COLUMN "probe" TEXT');
        await tx.$executeRawUnsafe('SELECT 1/0');
      }),
    ).rejects.toThrow();
    const cols = await prisma.$queryRaw<Array<{ column_name: string }>>`SELECT column_name FROM information_schema.columns WHERE table_name = 'ChecklistItem' AND column_name = 'probe'`;
    expect(cols).toHaveLength(0);
  });
});
