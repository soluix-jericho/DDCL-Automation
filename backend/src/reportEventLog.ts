import type { EventSink } from './ddclEventLog';

/** NFR3.46: a list slower than this is logged at warn level. */
export const SLOW_LIST_MS = 2_000;

export interface ListEvent {
  durationMs: number;
  /** HTTP status the request ended with. */
  status: number;
  rows?: number;
  total?: number;
  hasSearch: boolean;
  hasStatus: boolean;
  hasDate: boolean;
  sortBy?: string;
  page?: number;
  /** Failure class (report-timeout, db-unreachable, ...); never a message, a query or a parameter (NFR2.66). */
  errorClass?: string;
}

/**
 * NFR3.44, NFR3.45: one `ddcl.list` JSON line per request from a whitelist of fields. The search text, titles,
 * step names and creator names never reach it; only whether a filter was used.
 */
export function logListEvent(log: EventSink & { error: EventSink['info'] }, e: ListEvent): void {
  const line: Record<string, unknown> = { event: 'ddcl.list' };
  for (const key of ['durationMs', 'rows', 'total', 'status', 'hasSearch', 'hasStatus', 'hasDate', 'sortBy', 'page', 'errorClass'] as const) {
    if (e[key] !== undefined) line[key] = e[key];
  }
  if (e.status >= 500) log.error(line, 'DDCL list failed');
  else if (e.durationMs > SLOW_LIST_MS) log.warn(line, 'DDCL list slow');
  else log.info(line, 'DDCL list');
}
