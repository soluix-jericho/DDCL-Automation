import { Prisma, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ddclTx } from '../../src/ddclTx';
import { RetryExhausted, ServiceBusyError } from '../../src/errors';
import { createTestPrisma, makeDdcl, truncateAll } from '../helpers/db';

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

const lockRow = (tx: Prisma.TransactionClient, id: string) => tx.$queryRaw`SELECT id FROM "DdclDocument" WHERE id = ${id} FOR UPDATE`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fakePrisma(code: string): PrismaClient {
  return {
    $transaction: async () => {
      throw new Prisma.PrismaClientKnownRequestError('boom', { code, clientVersion: 'test' });
    },
  } as unknown as PrismaClient;
}

describe('ddclTx (NFR3.30-NFR3.33)', () => {
  it('commits on success and rolls back everything when fn throws', async () => {
    const a = await makeDdcl(prisma);
    await expect(
      ddclTx(prisma, async (tx) => {
        await tx.ddclDocument.update({ where: { id: a.id }, data: { title: 'Berubah' } });
        throw new Error('gagal di tengah');
      }),
    ).rejects.toThrow('gagal di tengah');
    expect((await prisma.ddclDocument.findUniqueOrThrow({ where: { id: a.id } })).title).toBe('D');
    await ddclTx(prisma, (tx) => tx.ddclDocument.update({ where: { id: a.id }, data: { title: 'Sah' } }));
    expect((await prisma.ddclDocument.findUniqueOrThrow({ where: { id: a.id } })).title).toBe('Sah');
  });

  it('turns a row-lock wait over lock_timeout (55P03) into ServiceBusyError lock-wait', async () => {
    const a = await makeDdcl(prisma);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let held!: () => void;
    const holding = new Promise<void>((r) => (held = r));
    const holder = prisma.$transaction(async (tx) => {
      await lockRow(tx, a.id);
      held();
      await gate;
    });
    await holding;
    const err = (await ddclTx(prisma, (tx) => lockRow(tx, a.id), { lockTimeoutMs: 200 }).catch((e) => e)) as ServiceBusyError;
    release();
    await holder;
    expect(err).toBeInstanceOf(ServiceBusyError);
    expect(err.reason).toBe('lock-wait');
  });

  it('restarts the whole transaction once after a deadlock, then succeeds', async () => {
    const a = await makeDdcl(prisma);
    const b = await makeDdcl(prisma);
    const attempts = { one: 0, two: 0 };
    let arrived = 0;
    let open!: () => void;
    const bothHold = new Promise<void>((r) => (open = r));
    const hit = () => {
      arrived += 1;
      if (arrived === 2) open();
    };
    const run = (key: 'one' | 'two', first: string, second: string) =>
      ddclTx(prisma, async (tx) => {
        attempts[key] += 1;
        await lockRow(tx, first);
        if (attempts[key] === 1) {
          hit();
          await bothHold;
        }
        await lockRow(tx, second);
        return key;
      });
    const results = await Promise.all([run('one', a.id, b.id), run('two', b.id, a.id)]);
    expect(results.sort()).toEqual(['one', 'two']);
    expect(attempts.one + attempts.two).toBe(3); // exactly one of them ran twice
  }, 30000);

  it('gives RetryExhausted (409) when the deadlock repeats', async () => {
    await expect(ddclTx(fakePrisma('P2034'), async () => 1, { operation: 'x' })).rejects.toBeInstanceOf(RetryExhausted);
  });

  it('maps a transaction that runs past its timeout to ServiceBusyError tx-timeout', async () => {
    const a = await makeDdcl(prisma);
    const err = await ddclTx(
      prisma,
      async (tx) => {
        await lockRow(tx, a.id);
        await sleep(800);
        await lockRow(tx, a.id);
      },
      { timeout: 300 },
    ).catch((e) => e);
    expect(err).toBeInstanceOf(ServiceBusyError);
    expect(err.reason).toBe('tx-timeout');
  });

  it('maps an exhausted connection pool (P2024) to ServiceBusyError pool', async () => {
    const err = await ddclTx(fakePrisma('P2024'), async () => 1).catch((e) => e);
    expect(err).toBeInstanceOf(ServiceBusyError);
    expect(err.reason).toBe('pool');
  });

  it('lets other errors through unchanged', async () => {
    await expect(ddclTx(fakePrisma('P2002'), async () => 1)).rejects.toMatchObject({ code: 'P2002' });
  });
});
