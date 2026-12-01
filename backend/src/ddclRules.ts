import { ValidationError } from './errors';
import type { HeaderInput } from './rules';

/** NFR2.40-NFR2.41: input limits of U3. Characters are UTF-16 units after trimming. */
export const LIMITS = {
  title: 200,
  shortText: 200,
  longText: 5_000,
  noteChars: 500,
  valueChars: 5_000,
  valuesBytes: 50 * 1024,
} as const;

/** NFR2.41: most rows in one list (checklist or rollback) of a DDCL. */
export const MAX_ITEMS_PER_LIST = 200;

export type DdclStatusName = 'Draft' | 'SudahDikirim' | 'Tereksekusi' | 'DiRollback';
export type StatusAction = 'submit' | 'execute' | 'rollback';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

function validDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function asObject(input: unknown, field: string): Record<string, unknown> {
  if (input === undefined || input === null) return {};
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError(`${field} harus berupa objek`, [field]);
  }
  return input as Record<string, unknown>;
}

/** The seven header fields in the order the screen shows them; the last one is optional (BR3.1). */
const HEADER_RULES = [
  { key: 'date', kind: 'date', required: true },
  { key: 'startDate', kind: 'date', required: true },
  { key: 'impactedSystem', kind: 'text', max: LIMITS.shortText, required: true },
  { key: 'environment', kind: 'text', max: LIMITS.shortText, required: true },
  { key: 'phaseRelease', kind: 'text', max: LIMITS.shortText, required: true },
  { key: 'releaseObjective', kind: 'text', max: LIMITS.longText, required: true },
  { key: 'technicalChange', kind: 'text', max: LIMITS.longText, required: false },
] as const;

export type CompleteHeader = {
  date: string;
  startDate: string;
  impactedSystem: string;
  environment: string;
  phaseRelease: string;
  releaseObjective: string;
  technicalChange: string | null;
};

function problem(fields: string[]): never {
  throw new ValidationError(`Field belum valid atau belum diisi: ${fields.join(', ')}`, fields);
}

/** Checks the merged header and (when given) the title; names every bad field at once (BR3.1). */
function checkMerged(title: string | undefined, header: Record<string, unknown>): CompleteHeader {
  const bad: string[] = [];
  if (title !== undefined && (title === '' || title.length > LIMITS.title)) bad.push('title');
  const out: Record<string, string | null> = {};
  for (const rule of HEADER_RULES) {
    const raw = header[rule.key];
    const empty = raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '');
    if (empty) {
      if (rule.required) bad.push(rule.key);
      out[rule.key] = null;
      continue;
    }
    if (typeof raw !== 'string') {
      bad.push(rule.key);
      continue;
    }
    const value = raw.trim();
    if (rule.kind === 'date' ? !validDate(value) : value.length > rule.max) bad.push(rule.key);
    out[rule.key] = value;
  }
  if (bad.length > 0) problem(bad);
  return out as CompleteHeader;
}

function trimmedTitle(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export interface CreateDdclInput {
  title: string;
  releaseHeader: CompleteHeader;
}

/** BR3.1: title and every header field except technicalChange are required. */
export function validateCreateDdcl(body: unknown): CreateDdclInput {
  const b = asObject(body, 'body');
  const header = asObject(b.releaseHeader, 'releaseHeader');
  const title = trimmedTitle(b.title);
  // A title that is not a string counts as empty; the shared check reports it together with the header fields.
  return { title, releaseHeader: checkMerged(title, header) };
}

export interface HeaderPatch {
  /** Present only when the request carried a title (a derived version title is never re-checked, BR3.14). */
  title?: string;
  header: Partial<CompleteHeader>;
}

/** BR3.1: the stored values with the changes applied must still be complete; only sent fields are written. */
export function validateHeaderPatch(
  body: unknown,
  stored: { title: string; header: HeaderInput | null },
): HeaderPatch {
  const b = asObject(body, 'body');
  const sent = asObject(b.releaseHeader, 'releaseHeader');
  const merged: Record<string, unknown> = { ...(stored.header ?? {}) };
  for (const rule of HEADER_RULES) if (rule.key in sent) merged[rule.key] = sent[rule.key];
  const titleSent = 'title' in b;
  const title = titleSent ? trimmedTitle(b.title) : undefined;
  const complete = checkMerged(title, merged);
  const header: Partial<CompleteHeader> = {};
  for (const rule of HEADER_RULES) {
    if (rule.key in sent) (header as Record<string, unknown>)[rule.key] = complete[rule.key];
  }
  return title === undefined ? { header } : { title, header };
}

/** Used by submit: the stored header must be complete (BR3.1, BR3.8). */
export function assertHeaderComplete(header: HeaderInput | null): void {
  checkMerged(undefined, { ...(header ?? {}) });
}

/** BR3.4 / NFR2.41: an object of variable name to text; only variables of the row's own step are accepted. */
export function validateParameterValues(
  raw: unknown,
  variables: readonly string[],
): Record<string, string | null> | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ValidationError('parameterValues harus berupa objek nama variabel ke teks', ['parameterValues']);
  }
  const known = new Set(variables);
  const entries = Object.entries(raw as Record<string, unknown>);
  const unknown = entries.filter(([k]) => !known.has(k)).map(([k]) => k);
  if (unknown.length > 0) {
    throw new ValidationError(`Variabel tidak dikenal di step ini: ${unknown.join(', ')}`, ['parameterValues']);
  }
  for (const [k, v] of entries) {
    if (v !== null && typeof v !== 'string') {
      throw new ValidationError(`Nilai variabel ${k} harus berupa teks`, ['parameterValues']);
    }
    if (typeof v === 'string' && v.length > LIMITS.valueChars) {
      throw new ValidationError(`Nilai variabel ${k} lebih dari ${LIMITS.valueChars} karakter`, ['parameterValues']);
    }
  }
  if (Buffer.byteLength(JSON.stringify(raw), 'utf8') > LIMITS.valuesBytes) {
    throw new ValidationError('Total nilai isian melebihi 50 KB', ['parameterValues']);
  }
  return Object.fromEntries(entries) as Record<string, string | null>;
}

/** BR3.3: a position is an integer of at least 1. */
export function validateOrder(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1) {
    throw new ValidationError('order harus bilangan bulat >= 1', ['order']);
  }
  return raw;
}

function requiredId(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new ValidationError(`Field wajib belum diisi: ${field}`, [field]);
  }
  return raw.trim();
}

export interface AddChecklistInput {
  stepId: string;
  order: number | undefined;
  /** Shape-checked later against the step's variables, once the snapshot is known. */
  parameterValues: unknown;
}

export function validateAddChecklist(body: unknown): AddChecklistInput {
  const b = asObject(body, 'body');
  return {
    stepId: requiredId(b.stepId, 'stepId'),
    order: b.order === undefined || b.order === null ? undefined : validateOrder(b.order),
    parameterValues: b.parameterValues,
  };
}

export function validateBundleItem(body: unknown): { bundleId: string; order: number | undefined } {
  const b = asObject(body, 'body');
  return {
    bundleId: requiredId(b.bundleId, 'bundleId'),
    order: b.order === undefined || b.order === null ? undefined : validateOrder(b.order),
  };
}

export interface ItemPatch {
  order: number | undefined;
  hasValues: boolean;
  parameterValues: unknown;
}

/** PATCH of a checklist or rollback row: order and/or the full values object, at least one (BR3.3, BR3.4). */
export function validateItemPatch(body: unknown): ItemPatch {
  const b = asObject(body, 'body');
  const hasValues = 'parameterValues' in b;
  const order = b.order === undefined ? undefined : validateOrder(b.order);
  if (order === undefined && !hasValues) {
    throw new ValidationError('Kirim order dan/atau parameterValues', ['order', 'parameterValues']);
  }
  return { order, hasValues, parameterValues: b.parameterValues };
}

export type DateField = 'sentAt' | 'executedAt' | 'rolledBackAt';
export const DATE_FIELDS: readonly DateField[] = ['sentAt', 'executedAt', 'rolledBackAt'];
export type StatusDates = Partial<Record<DateField, Date>>;

function parseDate(raw: unknown, field: string): Date {
  if (typeof raw !== 'string' || !(ISO_DATETIME.test(raw) || DATE_PATTERN.test(raw))) {
    throw new ValidationError(`${field} harus berformat tanggal ISO 8601`, [field]);
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime()) || (DATE_PATTERN.test(raw) && !validDate(raw))) {
    throw new ValidationError(`${field} bukan tanggal yang sah`, [field]);
  }
  return d;
}

/** BR3.7: any subset of the three status dates; each must be valid ISO 8601. */
export function validateDates(body: unknown, allowed: readonly DateField[] = DATE_FIELDS): StatusDates {
  const b = asObject(body, 'body');
  const out: StatusDates = {};
  for (const f of DATE_FIELDS) {
    if (b[f] === undefined) continue;
    if (!allowed.includes(f)) {
      throw new ValidationError(`${f} belum tercapai pada status ini`, [f]);
    }
    out[f] = parseDate(b[f], f);
  }
  return out;
}

/** BR3.7: sentAt <= executedAt <= rolledBackAt for the dates that are set; names the clashing pair. */
export function assertDateOrder(d: Partial<Record<DateField, Date | null>>): void {
  const set = DATE_FIELDS.filter((f) => d[f] != null);
  for (let i = 0; i < set.length; i++) {
    for (let j = i + 1; j < set.length; j++) {
      const a = set[i] as DateField;
      const b = set[j] as DateField;
      if ((d[a] as Date).getTime() > (d[b] as Date).getTime()) {
        throw new ValidationError(`${a} tidak boleh lebih akhir dari ${b}`, [a, b]);
      }
    }
  }
}

/** BR3.8: rollbackNote is optional, at most 500 characters; empty means none. */
export function validateRollbackNote(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw new ValidationError('rollbackNote harus berupa teks', ['rollbackNote']);
  const v = raw.trim();
  if (v.length > LIMITS.noteChars) {
    throw new ValidationError(`rollbackNote lebih dari ${LIMITS.noteChars} karakter`, ['rollbackNote']);
  }
  return v === '' ? null : v;
}

const FLOW: Record<StatusAction, { from: DdclStatusName; to: DdclStatusName }> = {
  submit: { from: 'Draft', to: 'SudahDikirim' },
  execute: { from: 'SudahDikirim', to: 'Tereksekusi' },
  rollback: { from: 'Tereksekusi', to: 'DiRollback' },
};

/** BR3.8: the status machine; only the button for the current status applies and nothing goes back. */
export function canTransition(from: string, action: StatusAction): boolean {
  return FLOW[action].from === from;
}

export function nextStatus(action: StatusAction): DdclStatusName {
  return FLOW[action].to;
}

export function expectedStatus(action: StatusAction): DdclStatusName {
  return FLOW[action].from;
}

/** BR3.14: statuses a new version may start from. */
export function canRevise(status: string): boolean {
  return status === 'SudahDikirim' || status === 'Tereksekusi' || status === 'DiRollback';
}

/** BR3.14: "<title of version 1> v<N>". */
export function nextVersionTitle(familyTitle: string, n: number): string {
  return `${familyTitle} v${n}`;
}
