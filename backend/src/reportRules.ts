import { ValidationError } from './errors';
import type { DdclStatusName } from './ddclRules';

/** BR5.7: the page size is fixed; the client cannot change it. */
export const PAGE_SIZE = 25;
export const MAX_SEARCH_CHARS = 200;
export const MAX_PAGE = 100_000;
/** NFR2.61: longest raw URL (path and query string) the list route accepts. */
export const MAX_URL_CHARS = 2_048;

export const STATUS_NAMES = ['Draft', 'SudahDikirim', 'Tereksekusi', 'DiRollback'] as const satisfies readonly DdclStatusName[];
export const DATE_FIELDS = ['created', 'sent'] as const;
export const SORT_FIELDS = ['createdAt', 'title', 'sentAt', 'status'] as const;
export const ORDERS = ['asc', 'desc'] as const;

export type DateField = (typeof DATE_FIELDS)[number];
export type SortField = (typeof SORT_FIELDS)[number];
export type SortOrder = (typeof ORDERS)[number];

/** A validated list request (entities.md DdclListQuery); every optional filter is null when absent. */
export interface ListQuery {
  /** Trimmed, not escaped. */
  search: string | null;
  status: DdclStatusName | null;
  dateField: DateField;
  /** YYYY-MM-DD, inclusive. */
  dateFrom: string | null;
  dateTo: string | null;
  sortBy: SortField;
  order: SortOrder;
  page: number;
}

export interface VersionRef {
  id: string;
  versionNumber: number;
  title: string;
  status: string;
}

/** One row of the list: a version family represented by its newest version (BR5.1). */
export interface DdclFamilyRow {
  familyId: string;
  id: string;
  title: string;
  status: string;
  versionNumber: number;
  createdByName: string;
  createdAt: string;
  sentAt: string | null;
  stepCount: number;
  stepNames: string[];
  versions: VersionRef[];
}

export interface DdclListPage {
  items: DdclFamilyRow[];
  total: number;
  page: number;
  pageSize: number;
}

/** Status order of the lifecycle, used by sortBy=status (BR5.6). Values are the database labels. */
export const STATUS_CYCLE = ['Draft', 'Sudah Dikirim', 'Tereksekusi', 'Di-rollback'] as const;

/** Default direction per column (BR5.6). */
export const DEFAULT_ORDER: Record<SortField, SortOrder> = {
  createdAt: 'desc',
  sentAt: 'desc',
  title: 'asc',
  status: 'asc',
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Percent, underscore and backslash are plain characters in a search, not LIKE wildcards (BR5.3). */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}

/** A query value as one string: a repeated parameter keeps its first value; empty means absent. */
function one(raw: unknown): string | undefined {
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (typeof v !== 'string') return undefined;
  return v === '' ? undefined : v;
}

function oneOf<T extends string>(value: string | undefined, allowed: readonly T[]): T | null | undefined {
  if (value === undefined) return null;
  return (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

/**
 * Validates every list parameter at once (BR5.3-BR5.7, BR5.15): all problems are collected into a single
 * 400 validation_error. Messages name the field and the rule, never the value sent (NFR2.66).
 */
export function parseListQuery(raw: Record<string, unknown> | undefined): ListQuery {
  const q = raw ?? {};
  const problems: Array<{ field: string; message: string }> = [];
  const bad = (field: string, message: string) => problems.push({ field, message });

  let search: string | null = null;
  const rawSearch = one(q.search);
  if (rawSearch !== undefined) {
    const t = rawSearch.trim();
    if (t.length > MAX_SEARCH_CHARS) bad('search', `search paling banyak ${MAX_SEARCH_CHARS} karakter`);
    else if (t !== '') search = t;
  }

  const status = oneOf(one(q.status), STATUS_NAMES);
  if (status === undefined) bad('status', `status harus salah satu dari ${STATUS_NAMES.join(', ')}`);

  const dateField = oneOf(one(q.dateField), DATE_FIELDS);
  if (dateField === undefined) bad('dateField', `dateField harus salah satu dari ${DATE_FIELDS.join(', ')}`);

  const dates: Record<'dateFrom' | 'dateTo', string | null> = { dateFrom: null, dateTo: null };
  for (const key of ['dateFrom', 'dateTo'] as const) {
    const v = one(q[key]);
    if (v === undefined) continue;
    if (!validDate(v)) bad(key, `${key} harus tanggal yang sah berbentuk YYYY-MM-DD`);
    else dates[key] = v;
  }
  if (dates.dateFrom && dates.dateTo && dates.dateFrom > dates.dateTo) {
    bad('dateFrom', 'dateFrom tidak boleh setelah dateTo');
  }

  const sortBy = oneOf(one(q.sortBy), SORT_FIELDS);
  if (sortBy === undefined) bad('sortBy', `sortBy harus salah satu dari ${SORT_FIELDS.join(', ')}`);
  const order = oneOf(one(q.order), ORDERS);
  if (order === undefined) bad('order', `order harus salah satu dari ${ORDERS.join(', ')}`);

  let page = 1;
  const rawPage = one(q.page);
  if (rawPage !== undefined) {
    const n = Number(rawPage);
    if (!/^\d+$/.test(rawPage) || n < 1 || n > MAX_PAGE) bad('page', `page harus bilangan bulat 1 sampai ${MAX_PAGE}`);
    else page = n;
  }

  if (problems.length > 0) {
    const fields = [...new Set(problems.map((p) => p.field))];
    throw new ValidationError(problems.map((p) => p.message).join('; '), fields);
  }
  const sort = sortBy ?? 'createdAt';
  return {
    search,
    status: status ?? null,
    dateField: dateField ?? 'created',
    dateFrom: dates.dateFrom,
    dateTo: dates.dateTo,
    sortBy: sort,
    order: order ?? DEFAULT_ORDER[sort],
    page,
  };
}
