import type { DdclFamilyRow, DdclListPage } from '../../src/api';

export { bodyOf, callsTo, json, me, mockFetch } from '../u4/mock';
export type { Handler } from '../u4/mock';

let n = 0;

/** One Dashboard row; a single-version family unless `versions` says otherwise. */
export function row(over: Partial<DdclFamilyRow> = {}): DdclFamilyRow {
  n++;
  const id = over.id ?? `d${n}`;
  const title = over.title ?? `DDCL ${n}`;
  return {
    familyId: over.familyId ?? id,
    id,
    title,
    status: 'Draft',
    versionNumber: 1,
    createdByName: 'Ana',
    createdAt: '2026-11-02T03:00:00.000Z',
    sentAt: null,
    stepCount: 0,
    stepNames: [],
    versions: [{ id, versionNumber: 1, title, status: 'Draft' }],
    ...over,
  };
}

export function page(items: DdclFamilyRow[], over: Partial<DdclListPage> = {}): DdclListPage {
  return { items, total: items.length, page: 1, pageSize: 25, ...over };
}

/** The query of the n-th list request (0 = first) as a plain object. */
export function queryOf(
  calls: Array<Parameters<typeof fetch>>,
  index: number,
): Record<string, string> {
  const listCalls = calls.filter(([u]) => new URL(String(u)).pathname === '/api/v1/ddcls');
  return Object.fromEntries(new URL(String(listCalls[index]?.[0])).searchParams.entries());
}
