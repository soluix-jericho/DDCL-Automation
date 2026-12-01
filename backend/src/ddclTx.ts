import { Prisma, PrismaClient } from '@prisma/client';
import { RetryExhausted, ServiceBusyError } from './errors';
import { isDeadlock, isPoolExhausted } from './libraryTx';

export interface DdclTxOptions {
  /** Prisma transaction timeout in ms (default 10 s; tests shrink it). */
  timeout?: number;
  /** Row-lock wait limit in ms (default 3 s; tests shrink it). */
  lockTimeoutMs?: number;
  /** Name used in the RetryExhausted message. */
  operation?: string;
}

/** SQLSTATE 55P03: a row lock was not granted within lock_timeout. */
export function isLockTimeout(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2010') {
    if ((err.meta as { code?: string } | undefined)?.code === '55P03') return true;
  }
  return err instanceof Error && /lock timeout|55P03/i.test(err.message);
}

function isTxTimeout(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2028';
}

/**
 * One transaction per DDCL change (NFR3.30). `lock_timeout` makes a long wait for a row lock fail fast as 503;
 * a deadlock (with a Library write that holds Step locks, for example) restarts the whole transaction once, which
 * is safe because nothing was saved, and then gives RetryExhausted (409). `fn` must therefore only touch the database.
 */
export async function ddclTx<T>(
  prisma: PrismaClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  opts: DdclTxOptions = {},
): Promise<T> {
  const lockMs = Math.max(1, Math.floor(opts.lockTimeoutMs ?? 3_000));
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${lockMs}ms'`); // fixed number, no user input
          return fn(tx);
        },
        { timeout: opts.timeout ?? 10_000, maxWait: 5_000 },
      );
    } catch (err) {
      if (isPoolExhausted(err)) throw new ServiceBusyError('pool');
      if (isLockTimeout(err)) throw new ServiceBusyError('lock-wait');
      if (isDeadlock(err)) {
        if (attempt >= 1) throw new RetryExhausted(opts.operation ?? 'ddclTx');
        continue;
      }
      if (isTxTimeout(err)) throw new ServiceBusyError('tx-timeout');
      throw err;
    }
  }
}
