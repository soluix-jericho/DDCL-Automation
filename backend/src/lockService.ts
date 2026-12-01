import { Prisma } from '@prisma/client';
import { DdclConflictError, DdclReadOnlyError, NotFoundError } from './errors';
import type { DbClient } from './stepRepository';

export interface LockConfig {
  ttlMinutes: number;
  renewMinutes: number;
}

/** What GET returns about the lock (BR3.9); the holder's name, never the id or email. */
export interface LockInfo {
  lockedBy: string | null;
  lockExpiresAt: string | null;
  lockedByMe: boolean;
  /** NFR3.34: how often an open edit screen should renew. */
  renewEveryMs: number;
}

interface HeaderRow {
  id: string;
  status: string;
  lockedByUserId: string | null;
  holderName: string | null;
  lockedAt: Date | null;
  /** Computed by the database clock, so every process agrees (BR3.9). */
  active: boolean;
}

// timestamp columns hold UTC wall time; "now() AT TIME ZONE 'UTC'" is the same wall time whatever the session zone is.
const NOW = Prisma.sql`(now() AT TIME ZONE 'UTC')`;

function activeSql(ttl: number) {
  return Prisma.sql`("lockedAt" IS NOT NULL AND "lockedAt" >= ${NOW} - make_interval(mins => ${ttl}::int))`;
}

/** Reads the header row; with `forUpdate` it locks the row for the rest of the transaction (BR3.10). */
async function readRow(db: DbClient, id: string, ttl: number, forUpdate: boolean): Promise<HeaderRow> {
  const rows = await db.$queryRaw<HeaderRow[]>`
    SELECT d."id", d."status"::text AS "status", d."lockedByUserId", u."name" AS "holderName", d."lockedAt",
           ${activeSql(ttl)} AS "active"
    FROM "DdclDocument" d LEFT JOIN "User" u ON u."id" = d."lockedByUserId"
    WHERE d."id" = ${id}
    ${forUpdate ? Prisma.sql`FOR UPDATE OF d` : Prisma.empty}`;
  const row = rows[0];
  if (!row) throw new NotFoundError(`DDCL tidak ditemukan: ${id}`);
  return row;
}

function lockExpiry(lockedAt: Date, ttl: number): string {
  return new Date(lockedAt.getTime() + ttl * 60_000).toISOString();
}

function conflictFor(row: HeaderRow, ttl: number): DdclConflictError {
  return new DdclConflictError('locked_by_other', `DDCL sedang diedit oleh ${row.holderName ?? 'pengguna lain'}.`, {
    lockedBy: row.holderName,
    lockExpiresAt: row.lockedAt ? lockExpiry(row.lockedAt, ttl) : null,
  });
}

/** BR3.9: take or renew the lock in one conditional UPDATE. 409 if another holder is active, 403 if not a Draft. */
export async function acquireOrRenew(db: DbClient, id: string, userId: string, ttl: number): Promise<{ acquired: boolean }> {
  const before = await db.$queryRaw<Array<{ holder: string | null; active: boolean }>>`
    SELECT "lockedByUserId" AS holder, ${activeSql(ttl)} AS "active" FROM "DdclDocument" WHERE "id" = ${id}`;
  const updated = await db.$executeRaw`
    UPDATE "DdclDocument" SET "lockedByUserId" = ${userId}, "lockedAt" = ${NOW}
    WHERE "id" = ${id} AND "status"::text = 'Draft'
      AND ("lockedByUserId" IS NULL OR "lockedByUserId" = ${userId} OR NOT ${activeSql(ttl)})`;
  if (updated === 1) {
    const prev = before[0];
    return { acquired: !(prev && prev.holder === userId && prev.active) };
  }
  const row = await readRow(db, id, ttl, false);
  if (row.status !== 'Draft') throw new DdclReadOnlyError();
  throw conflictFor(row, ttl);
}

/** BR3.9: idempotent release; 409 only when another holder is still active. */
export async function release(db: DbClient, id: string, userId: string, ttl: number): Promise<{ released: boolean }> {
  const updated = await db.$executeRaw`
    UPDATE "DdclDocument" SET "lockedByUserId" = NULL, "lockedAt" = NULL
    WHERE "id" = ${id} AND "lockedByUserId" = ${userId}`;
  if (updated === 1) return { released: true };
  const row = await readRow(db, id, ttl, false);
  if (row.lockedByUserId && row.lockedByUserId !== userId && row.active) throw conflictFor(row, ttl);
  return { released: false };
}

/**
 * BR3.10: inside the writing transaction, lock the header row, require a Draft and an active lock of the caller,
 * and renew it. A lock that ran out in the middle of a save therefore never lets the write through.
 */
export async function assertLock(db: DbClient, id: string, userId: string, ttl: number): Promise<void> {
  const row = await readRow(db, id, ttl, true);
  if (row.status !== 'Draft') throw new DdclReadOnlyError();
  if (row.lockedByUserId === userId && row.active) {
    await db.$executeRaw`UPDATE "DdclDocument" SET "lockedAt" = ${NOW} WHERE "id" = ${id}`;
    return;
  }
  if (row.lockedByUserId && row.lockedByUserId !== userId && row.active) throw conflictFor(row, ttl);
  throw new DdclConflictError('lock_required', 'Lock edit tidak dipegang atau sudah habis. Ambil lock lagi lalu simpan ulang.');
}

/** Row lock plus the facts the status routes need (no lock-ownership requirement). */
export async function lockHeaderRow(db: DbClient, id: string, ttl: number): Promise<HeaderRow> {
  return readRow(db, id, ttl, true);
}

export function lockInfo(
  row: { lockedByUserId: string | null; holderName: string | null; lockedAt: Date | null; active: boolean },
  userId: string,
  cfg: LockConfig,
): LockInfo {
  const live = row.lockedByUserId !== null && row.active;
  return {
    lockedBy: live ? row.holderName : null,
    lockExpiresAt: live && row.lockedAt ? lockExpiry(row.lockedAt, cfg.ttlMinutes) : null,
    lockedByMe: live && row.lockedByUserId === userId,
    renewEveryMs: cfg.renewMinutes * 60_000,
  };
}

export type { HeaderRow };
