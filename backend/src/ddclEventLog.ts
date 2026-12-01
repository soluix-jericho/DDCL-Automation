/** NFR3.40 / NFR2.43: one uniform JSON line per DDCL event, whitelisted fields only. Never header text or values. */
export type DdclEventName =
  | 'status_changed'
  | 'version_created'
  | 'ddcl_deleted'
  | 'lock_acquired'
  | 'lock_released'
  | 'dates_changed'
  | 'lock_conflict'
  | 'newer_version_exists'
  | 'readonly_write_rejected'
  | 'write_busy';

export interface DdclEvent {
  event: DdclEventName;
  ddclId?: string;
  userId?: string;
  fromStatus?: string;
  toStatus?: string;
  /** Names of the fields that changed (dates_changed): never their values. */
  fields?: string[];
  /** Id of the new or latest version (version_created, newer_version_exists). */
  otherDdclId?: string;
}

export interface EventSink {
  info: (obj: Record<string, unknown>, msg: string) => void;
  warn: (obj: Record<string, unknown>, msg: string) => void;
}

const WARN: ReadonlySet<DdclEventName> = new Set([
  'lock_conflict',
  'newer_version_exists',
  'readonly_write_rejected',
  'write_busy',
]);

export function logDdclEvent(log: EventSink, e: DdclEvent): void {
  const line: Record<string, unknown> = { event: e.event };
  for (const key of ['ddclId', 'userId', 'fromStatus', 'toStatus', 'fields', 'otherDdclId'] as const) {
    if (e[key] !== undefined) line[key] = e[key];
  }
  (WARN.has(e.event) ? log.warn : log.info).call(log, line, `DDCL ${e.event}`);
}
