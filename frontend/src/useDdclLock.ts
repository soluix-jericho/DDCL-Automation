import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, lockDdcl, LockInfo, unlockDdcl } from './api';

export type LockState = 'idle' | 'holding' | 'lost' | 'heldByOther';

export interface LockHolder {
  lockedBy: string | null;
  lockExpiresAt: string | null;
}

interface Options {
  ddclId: string;
  /** True while the screen may edit: the DDCL is a Draft and the role can write. */
  enabled: boolean;
  /** The lock as the last GET reported it. */
  initial: LockInfo | null;
}

/**
 * Edit lock of one open DDCL (BR3.9). Takes the lock when the screen opens (or uses the creator's), renews it every
 * `renewEveryMs` while the tab is open, warns after two failed renewals in a row, and releases it when the screen closes.
 * It never retries a save by itself: after a loss the person takes the lock again and presses Simpan again.
 */
export function useDdclLock({ ddclId, enabled, initial }: Options) {
  const [state, setState] = useState<LockState>('idle');
  const [holder, setHolder] = useState<LockHolder | null>(null);
  const [warning, setWarning] = useState(false);
  const failures = useRef(0);
  const renewEveryMs = initial?.renewEveryMs ?? 300_000;
  const stateRef = useRef<LockState>('idle');
  stateRef.current = state;
  const startedFor = useRef<string | null>(null);

  const take = useCallback(async (): Promise<boolean> => {
    try {
      await lockDdcl(ddclId);
      failures.current = 0;
      setWarning(false);
      setHolder(null);
      setState('holding');
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'locked_by_other') {
        setHolder({
          lockedBy: (err.data?.lockedBy as string | null) ?? null,
          lockExpiresAt: (err.data?.lockExpiresAt as string | null) ?? null,
        });
        setState('heldByOther');
      } else {
        setState('lost');
      }
      return false;
    }
  }, [ddclId]);

  // Opening: use the creator's own lock, show someone else's, or take a free one.
  const initialLock = initial;
  useEffect(() => {
    if (!enabled || !initialLock) return;
    if (startedFor.current === ddclId) return;
    startedFor.current = ddclId;
    if (initialLock.lockedByMe) setState('holding');
    else if (initialLock.lockedBy) {
      setHolder({ lockedBy: initialLock.lockedBy, lockExpiresAt: initialLock.lockExpiresAt });
      setState('heldByOther');
    } else void take();
  }, [enabled, initialLock, ddclId, take]);

  // Renewal while the tab is open.
  useEffect(() => {
    if (!enabled || state !== 'holding') return;
    const timer = setInterval(() => {
      lockDdcl(ddclId)
        .then(() => {
          failures.current = 0;
          setWarning(false);
        })
        .catch((err: unknown) => {
          if (err instanceof ApiError && err.code === 'locked_by_other') {
            setHolder({ lockedBy: (err.data?.lockedBy as string | null) ?? null, lockExpiresAt: null });
            setState('heldByOther');
            return;
          }
          failures.current += 1;
          if (failures.current >= 2) setWarning(true);
        });
    }, renewEveryMs);
    return () => clearInterval(timer);
  }, [enabled, state, ddclId, renewEveryMs]);

  // Closing the screen: release what this screen holds. A lock that was never taken is left alone.
  useEffect(
    () => () => {
      if (stateRef.current === 'holding') void unlockDdcl(ddclId).catch(() => undefined);
    },
    [ddclId],
  );

  /** A save answered 409: the lock ran out (lost) or someone else has it (heldByOther). */
  const markLost = useCallback((code: string | null, data: Record<string, unknown> | null) => {
    if (code === 'locked_by_other') {
      setHolder({
        lockedBy: (data?.lockedBy as string | null) ?? null,
        lockExpiresAt: (data?.lockExpiresAt as string | null) ?? null,
      });
      setState('heldByOther');
    } else {
      setState('lost');
    }
  }, []);

  /** Gives the lock up on purpose (status change or closing); the screen keeps what it shows. */
  const release = useCallback(async () => {
    if (stateRef.current !== 'holding') return;
    setState('idle');
    await unlockDdcl(ddclId).catch(() => undefined);
  }, [ddclId]);

  return { state, holder, warning, take, markLost, release };
}
