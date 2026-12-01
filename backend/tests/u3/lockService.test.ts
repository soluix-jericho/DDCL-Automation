import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DdclConflictError, DdclReadOnlyError, NotFoundError } from '../../src/errors';
import { acquireOrRenew, assertLock, lockInfo, release } from '../../src/lockService';
import { createTestPrisma, makeDdcl, truncateAll } from '../helpers/db';
import { makeUser } from '../u4/helpers';
import { forceStatus, lockAs, setLockedAt } from './helpers';

const TTL = 15;
let prisma: PrismaClient;
beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
});

async function setup() {
  const [a, b] = [await makeUser(prisma, { name: 'Ana' }), await makeUser(prisma, { name: 'Budi' })];
  const d = await makeDdcl(prisma, { createdByUserId: a.id });
  return { a, b, d };
}
const row = (id: string) => prisma.ddclDocument.findUniqueOrThrow({ where: { id } });

describe('LockService (BR3.9, BR3.10)', () => {
  it('takes a free lock, then renews it for the same holder (acquired only the first time)', async () => {
    const { a, d } = await setup();
    expect(await acquireOrRenew(prisma, d.id, a.id, TTL)).toEqual({ acquired: true });
    await setLockedAt(prisma, d.id, 10);
    expect(await acquireOrRenew(prisma, d.id, a.id, TTL)).toEqual({ acquired: false });
    const r = await row(d.id);
    expect(r.lockedByUserId).toBe(a.id);
    expect(Date.now() - (r.lockedAt as Date).getTime()).toBeLessThan(60_000); // renewed to "now"
  });

  it('refuses another user while the lock is active, naming the holder and the expiry (409)', async () => {
    const { a, b, d } = await setup();
    await lockAs(prisma, d.id, a.id);
    const err = await acquireOrRenew(prisma, d.id, b.id, TTL).catch((e) => e);
    expect(err).toBeInstanceOf(DdclConflictError);
    expect(err).toMatchObject({ code: 'locked_by_other', extra: { lockedBy: 'Ana' } });
    expect(typeof err.extra.lockExpiresAt).toBe('string');
  });

  it('treats a lock older than 15 minutes (database clock) as released and lets another user take it', async () => {
    const { a, b, d } = await setup();
    await lockAs(prisma, d.id, a.id);
    await setLockedAt(prisma, d.id, 16);
    expect(await acquireOrRenew(prisma, d.id, b.id, TTL)).toEqual({ acquired: true });
    expect((await row(d.id)).lockedByUserId).toBe(b.id);
  });

  it('refuses to lock a DDCL that is not a Draft (403) and one that does not exist (404)', async () => {
    const { a, d } = await setup();
    await forceStatus(prisma, d.id, 'Sudah Dikirim');
    await expect(acquireOrRenew(prisma, d.id, a.id, TTL)).rejects.toBeInstanceOf(DdclReadOnlyError);
    await expect(acquireOrRenew(prisma, 'nope', a.id, TTL)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('release is idempotent, frees the holder, and answers 409 for another active holder', async () => {
    const { a, b, d } = await setup();
    await lockAs(prisma, d.id, a.id);
    await expect(release(prisma, d.id, b.id, TTL)).rejects.toMatchObject({ code: 'locked_by_other' });
    expect(await release(prisma, d.id, a.id, TTL)).toEqual({ released: true });
    expect(await release(prisma, d.id, a.id, TTL)).toEqual({ released: false });
    expect(await release(prisma, d.id, b.id, TTL)).toEqual({ released: false }); // no active lock: nothing to refuse
    expect((await row(d.id)).lockedByUserId).toBeNull();
  });

  it('release by another user succeeds when the holder\'s lock already expired', async () => {
    const { a, b, d } = await setup();
    await lockAs(prisma, d.id, a.id);
    await setLockedAt(prisma, d.id, 20);
    expect(await release(prisma, d.id, b.id, TTL)).toEqual({ released: false });
  });

  it('assertLock: passes for the active holder and renews; lock_required without or after expiry; locked_by_other for someone else', async () => {
    const { a, b, d } = await setup();
    await expect(assertLock(prisma, d.id, a.id, TTL)).rejects.toMatchObject({ code: 'lock_required' });
    await lockAs(prisma, d.id, a.id);
    await setLockedAt(prisma, d.id, 14);
    await expect(assertLock(prisma, d.id, a.id, TTL)).resolves.toBeUndefined();
    expect(Date.now() - ((await row(d.id)).lockedAt as Date).getTime()).toBeLessThan(60_000);
    await expect(assertLock(prisma, d.id, b.id, TTL)).rejects.toMatchObject({ code: 'locked_by_other' });
    await setLockedAt(prisma, d.id, 16);
    await expect(assertLock(prisma, d.id, a.id, TTL)).rejects.toMatchObject({ code: 'lock_required' });
  });

  it('assertLock refuses a non-Draft with the read-only error', async () => {
    const { a, d } = await setup();
    await forceStatus(prisma, d.id, 'Tereksekusi');
    await expect(assertLock(prisma, d.id, a.id, TTL)).rejects.toBeInstanceOf(DdclReadOnlyError);
  });

  it('lockInfo reports holder, expiry, lockedByMe and the renewal interval; an expired lock shows as free', () => {
    const cfg = { ttlMinutes: 15, renewMinutes: 5 };
    const at = new Date('2026-12-01T10:00:00Z');
    const mine = lockInfo({ lockedByUserId: 'u1', holderName: 'Ana', lockedAt: at, active: true }, 'u1', cfg);
    expect(mine).toEqual({ lockedBy: 'Ana', lockExpiresAt: '2026-12-01T10:15:00.000Z', lockedByMe: true, renewEveryMs: 300_000 });
    expect(lockInfo({ lockedByUserId: 'u1', holderName: 'Ana', lockedAt: at, active: true }, 'u2', cfg).lockedByMe).toBe(false);
    expect(lockInfo({ lockedByUserId: 'u1', holderName: 'Ana', lockedAt: at, active: false }, 'u1', cfg)).toMatchObject({ lockedBy: null, lockExpiresAt: null, lockedByMe: false });
  });
});
