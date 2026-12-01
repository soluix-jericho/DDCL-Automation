import { describe, expect, it } from 'vitest';
import {
  assertDateOrder,
  canRevise,
  canTransition,
  LIMITS,
  nextVersionTitle,
  validateAddChecklist,
  validateBundleItem,
  validateCreateDdcl,
  validateDates,
  validateHeaderPatch,
  validateItemPatch,
  validateOrder,
  validateParameterValues,
  validateRollbackNote,
} from '../../src/ddclRules';
import { ValidationError } from '../../src/errors';
import { ddclBody, validHeader } from '../helpers/ddcl';

function fieldsOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (e) {
    if (e instanceof ValidationError) return e.fields;
    throw e;
  }
  return [];
}

describe('validateCreateDdcl (BR3.1)', () => {
  it('accepts a complete header and trims the values; technicalChange is optional', () => {
    const out = validateCreateDdcl({ title: '  Rilis  ', releaseHeader: validHeader({ environment: ' PROD ' }) });
    expect(out.title).toBe('Rilis');
    expect(out.releaseHeader).toMatchObject({ environment: 'PROD', technicalChange: null });
  });

  it('names every empty required field at once', () => {
    expect(fieldsOf(() => validateCreateDdcl({}))).toEqual([
      'title', 'date', 'startDate', 'impactedSystem', 'environment', 'phaseRelease', 'releaseObjective',
    ]);
    expect(fieldsOf(() => validateCreateDdcl(ddclBody('  ', { impactedSystem: '   ', date: '' })))).toEqual([
      'title', 'date', 'impactedSystem',
    ]);
  });

  it('accepts the limits exactly and rejects one over (200 / 5000)', () => {
    const at = validateCreateDdcl(ddclBody('t'.repeat(200), { environment: 'e'.repeat(200), releaseObjective: 'o'.repeat(5000), technicalChange: 'x'.repeat(5000) }));
    expect(at.title).toHaveLength(200);
    expect(fieldsOf(() => validateCreateDdcl(ddclBody('t'.repeat(201))))).toEqual(['title']);
    expect(fieldsOf(() => validateCreateDdcl(ddclBody('t', { environment: 'e'.repeat(201) })))).toEqual(['environment']);
    expect(fieldsOf(() => validateCreateDdcl(ddclBody('t', { releaseObjective: 'o'.repeat(5001) })))).toEqual(['releaseObjective']);
    expect(fieldsOf(() => validateCreateDdcl(ddclBody('t', { technicalChange: 'x'.repeat(5001) })))).toEqual(['technicalChange']);
  });

  it('rejects dates that are not real calendar days or not YYYY-MM-DD', () => {
    expect(fieldsOf(() => validateCreateDdcl(ddclBody('t', { date: '2026-02-30', startDate: '26-10-2026' })))).toEqual(['date', 'startDate']);
  });

  it('rejects a non-object body parts and non-string fields', () => {
    expect(fieldsOf(() => validateCreateDdcl({ title: 'T', releaseHeader: 'x' }))).toEqual(['releaseHeader']);
    expect(fieldsOf(() => validateCreateDdcl(ddclBody('t', { environment: 5 })))).toEqual(['environment']);
  });
});

describe('validateHeaderPatch (BR3.1, BR3.14)', () => {
  const stored = { title: 'DDCL', header: validHeader() };

  it('checks the merged result: a filled field cannot be emptied, an untouched one stays valid', () => {
    expect(fieldsOf(() => validateHeaderPatch({ releaseHeader: { environment: '  ' } }, stored))).toEqual(['environment']);
    expect(validateHeaderPatch({ releaseHeader: { environment: 'UAT' } }, stored)).toEqual({ header: { environment: 'UAT' } });
  });

  it('checks the title only when it is sent, so a derived title longer than 200 survives other edits', () => {
    const longStored = { title: 'x'.repeat(250), header: validHeader() };
    expect(validateHeaderPatch({ releaseHeader: { phaseRelease: 'P2' } }, longStored).title).toBeUndefined();
    expect(fieldsOf(() => validateHeaderPatch({ title: 'x'.repeat(250) }, longStored))).toEqual(['title']);
    expect(validateHeaderPatch({ title: ' Baru ' }, stored).title).toBe('Baru');
  });

  it('also reports a stored header that is already incomplete', () => {
    expect(fieldsOf(() => validateHeaderPatch({}, { title: 'T', header: {} }))).toContain('date');
  });
});

describe('validateParameterValues (BR3.4, NFR2.41)', () => {
  it('accepts an empty object, null values and known variables only', () => {
    expect(validateParameterValues({}, ['a'])).toEqual({});
    expect(validateParameterValues({ a: null, b: 'x' }, ['a', 'b'])).toEqual({ a: null, b: 'x' });
    expect(validateParameterValues(undefined, [])).toBeNull();
  });

  it('names unknown keys, non-text values and non-objects', () => {
    expect(() => validateParameterValues({ zzz: '1' }, ['a'])).toThrow(/zzz/);
    expect(() => validateParameterValues({ a: 1 }, ['a'])).toThrow(ValidationError);
    expect(() => validateParameterValues([], ['a'])).toThrow(ValidationError);
  });

  it('limits one value to 5000 characters and the whole object to 50 KB', () => {
    expect(validateParameterValues({ a: 'x'.repeat(LIMITS.valueChars) }, ['a'])).not.toBeNull();
    expect(() => validateParameterValues({ a: 'x'.repeat(LIMITS.valueChars + 1) }, ['a'])).toThrow(ValidationError);
    const names = Array.from({ length: 11 }, (_, i) => `v${i}`);
    expect(() => validateParameterValues(Object.fromEntries(names.map((n) => [n, 'y'.repeat(5000)])), names)).toThrow(/50 KB/);
  });
});

describe('order, items and bundle bodies (BR3.3)', () => {
  it('order must be an integer of at least 1', () => {
    expect(validateOrder(3)).toBe(3);
    for (const bad of [0, -1, 1.5, '2', null]) expect(() => validateOrder(bad)).toThrow(ValidationError);
  });

  it('validateAddChecklist and validateBundleItem need ids and a valid optional order', () => {
    expect(validateAddChecklist({ stepId: ' s ' })).toMatchObject({ stepId: 's', order: undefined });
    expect(fieldsOf(() => validateAddChecklist({}))).toEqual(['stepId']);
    expect(fieldsOf(() => validateAddChecklist({ stepId: 's', order: 0 }))).toEqual(['order']);
    expect(validateBundleItem({ bundleId: 'b', order: 2 })).toEqual({ bundleId: 'b', order: 2 });
    expect(fieldsOf(() => validateBundleItem({}))).toEqual(['bundleId']);
  });

  it('validateItemPatch needs order and/or parameterValues', () => {
    expect(validateItemPatch({ order: 2 })).toMatchObject({ order: 2, hasValues: false });
    expect(validateItemPatch({ parameterValues: null })).toMatchObject({ hasValues: true });
    expect(() => validateItemPatch({})).toThrow(ValidationError);
  });
});

describe('dates and status machine (BR3.7, BR3.8)', () => {
  it('accepts ISO 8601 and date-only, rejects other formats and impossible days', () => {
    expect(validateDates({ sentAt: '2026-11-01T10:00:00Z' }).sentAt?.toISOString()).toBe('2026-11-01T10:00:00.000Z');
    expect(validateDates({ sentAt: '2026-11-01' }).sentAt).toBeInstanceOf(Date);
    for (const bad of ['01/11/2026', '2026-02-30', '2026-11-01 10:00', 5]) {
      expect(fieldsOf(() => validateDates({ sentAt: bad }))).toEqual(['sentAt']);
    }
  });

  it('refuses a date that the current status has not reached', () => {
    expect(() => validateDates({ executedAt: '2026-11-01' }, ['sentAt'])).toThrow(/belum tercapai/);
  });

  it('names the clashing pair when the order is violated; the future is fine', () => {
    const d = (s: string) => new Date(s);
    expect(fieldsOf(() => assertDateOrder({ sentAt: d('2026-11-05'), executedAt: d('2026-11-01') }))).toEqual(['sentAt', 'executedAt']);
    expect(fieldsOf(() => assertDateOrder({ sentAt: d('2026-11-01'), executedAt: d('2026-11-02'), rolledBackAt: d('2026-11-01T12:00:00Z') }))).toEqual(['executedAt', 'rolledBackAt']);
    expect(() => assertDateOrder({ sentAt: d('2099-01-01'), executedAt: null })).not.toThrow();
  });

  it('rollbackNote: optional, trimmed, at most 500 characters', () => {
    expect(validateRollbackNote(undefined)).toBeNull();
    expect(validateRollbackNote('  ')).toBeNull();
    expect(validateRollbackNote(' alasan ')).toBe('alasan');
    expect(validateRollbackNote('x'.repeat(500))).toHaveLength(500);
    expect(() => validateRollbackNote('x'.repeat(501))).toThrow(ValidationError);
  });

  it('canTransition allows only the button of the current status', () => {
    const table: Array<[string, 'submit' | 'execute' | 'rollback', boolean]> = [
      ['Draft', 'submit', true], ['SudahDikirim', 'submit', false], ['Tereksekusi', 'submit', false], ['DiRollback', 'submit', false],
      ['Draft', 'execute', false], ['SudahDikirim', 'execute', true], ['Tereksekusi', 'execute', false], ['DiRollback', 'execute', false],
      ['Draft', 'rollback', false], ['SudahDikirim', 'rollback', false], ['Tereksekusi', 'rollback', true], ['DiRollback', 'rollback', false],
    ];
    for (const [from, action, ok] of table) expect(canTransition(from, action), `${from} ${action}`).toBe(ok);
  });

  it('versions: only sent statuses can be revised; titles follow "<title> v<N>"', () => {
    expect(['Draft', 'SudahDikirim', 'Tereksekusi', 'DiRollback'].map(canRevise)).toEqual([false, true, true, true]);
    expect(nextVersionTitle('DDCL BCAS PROD 202611', 2)).toBe('DDCL BCAS PROD 202611 v2');
  });
});
