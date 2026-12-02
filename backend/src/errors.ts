/** Domain errors. The central error handler maps these to HTTP responses (BR1.1, BR1.4, BR1.5). */

export class ValidationError extends Error {
  constructor(
    message: string,
    public readonly fields: string[] = [],
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

/** BR2.3 / BR2.11: a unique name is already taken. `existing` is the full row so the screen can compare. */
export class ConflictError extends Error {
  constructor(
    message: string,
    public readonly existing: unknown,
    public readonly conflictOn: 'step' | 'rollbackStep' | 'bundle',
  ) {
    super(message);
    this.name = 'ConflictError';
  }
}

/** Overload protection: the write limiter is full or the connection pool is exhausted (503). */
export class ServiceBusyError extends Error {
  constructor(
    public readonly reason: 'write-limit' | 'pool' | 'hash' | 'lock-wait' | 'tx-timeout' | 'report-timeout' | 'db-unreachable',
    public readonly retryAfterSeconds = 2,
  ) {
    super(`Service busy: ${reason}`);
    this.name = 'ServiceBusyError';
  }
}

/** A Library transaction kept deadlocking or its lock set kept changing; the client may try again (409). */
export class RetryExhausted extends Error {
  constructor(operation: string) {
    super(`Library transaction ${operation} could not complete after retries`);
    this.name = 'RetryExhausted';
  }
}

/** Database unreachable. Original detail is kept in `cause` for server logs only (BR1.5). */
export class DatabaseUnavailable extends Error {
  constructor(
    public readonly operation: string,
    public readonly originalCause: unknown,
  ) {
    super(`Database unavailable during ${operation}`);
    this.name = 'DatabaseUnavailable';
  }
}

/** Template workbook missing or unreadable (BR1.4). */
export class TemplateUnavailable extends Error {
  constructor(
    public readonly expectedPath: string,
    public readonly originalCause?: unknown,
  ) {
    super(`Excel template cannot be loaded from: ${expectedPath}`);
    this.name = 'TemplateUnavailable';
  }
}

/** No valid session, or wrong credentials. Always answered with the same generic 401 (BR4.3, BR4.8). */
export class UnauthorizedError extends Error {
  constructor(message = 'unauthorized') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

/** Valid session but the role is too low, or the Origin is not allowed (403; BR4.9, BR4.15). */
export class ForbiddenError extends Error {
  constructor(message = 'Hak akses tidak cukup untuk aksi ini.') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

/** The email is locked after repeated failures (429 with Retry-After; BR4.4). */
export class TooManyAttemptsError extends Error {
  constructor(public readonly retryAfterSeconds: number) {
    super('Too many attempts');
    this.name = 'TooManyAttemptsError';
  }
}

/** An account rule refuses the change: duplicate email, last admin, self-action, ... (409; BR4.13, BR4.14, BR4.19). */
export class AccountConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountConflictError';
  }
}

/** U3: a DDCL write that conflicts with the lock, the version chain or the status (409 with a code; BR3.8-BR3.10, BR3.14). */
export type DdclConflictCode = 'lock_required' | 'locked_by_other' | 'newer_version_exists' | 'status_conflict';

export class DdclConflictError extends Error {
  constructor(
    public readonly code: DdclConflictCode,
    message: string,
    /** Extra fields for the response body: the holder, the latest version or the current status. */
    public readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'DdclConflictError';
  }
}

/** BR3.11: the DDCL is no longer a Draft, so its content cannot be changed (403). */
export class DdclReadOnlyError extends ForbiddenError {
  constructor(message = 'DDCL sudah dikirim dan tidak bisa diedit langsung. Buat versi baru untuk mengubahnya.') {
    super(message);
    this.name = 'DdclReadOnlyError';
  }
}
