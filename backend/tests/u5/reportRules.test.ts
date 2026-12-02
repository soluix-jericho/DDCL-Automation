import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/errors';
import { escapeLikePattern, parseListQuery } from '../../src/reportRules';

const fieldsOf = (q: Record<string, unknown>): string[] => {
  try {
    parseListQuery(q);
  } catch (e) {
    if (e instanceof ValidationError) return e.fields;
    throw e;
  }
  return [];
};

describe('parseListQuery defaults (BR5.6, BR5.7)', () => {
  it('uses created/createdAt/desc/page 1 and no filters when nothing is sent', () => {
    expect(parseListQuery({})).toEqual({
      search: null, status: null, dateField: 'created', dateFrom: null, dateTo: null, sortBy: 'createdAt', order: 'desc', page: 1,
    });
    expect(parseListQuery(undefined).page).toBe(1);
  });

  it('defaults the direction per column: desc for dates, asc for title and status', () => {
    expect(parseListQuery({ sortBy: 'sentAt' }).order).toBe('desc');
    expect(parseListQuery({ sortBy: 'title' }).order).toBe('asc');
    expect(parseListQuery({ sortBy: 'status' }).order).toBe('asc');
    expect(parseListQuery({ sortBy: 'title', order: 'desc' }).order).toBe('desc');
  });
});

describe('search (BR5.3)', () => {
  it('accepts exactly 200 characters and rejects 201', () => {
    expect(parseListQuery({ search: 'a'.repeat(200) }).search).toHaveLength(200);
    expect(fieldsOf({ search: 'a'.repeat(201) })).toEqual(['search']);
  });

  it('trims the ends, and treats only spaces as no search', () => {
    expect(parseListQuery({ search: '  rilis  ' }).search).toBe('rilis');
    expect(parseListQuery({ search: '     ' }).search).toBeNull();
  });

  it('measures the length after trimming (200 characters plus padding is fine)', () => {
    expect(parseListQuery({ search: ` ${'a'.repeat(200)} ` }).search).toHaveLength(200);
  });

  it('escapes percent, underscore and backslash so they are plain characters', () => {
    expect(escapeLikePattern('50%_a\\b')).toBe('50\\%\\_a\\\\b');
    expect(escapeLikePattern('plain')).toBe('plain');
  });
});

describe('status, dateField, sortBy, order (BR5.4-BR5.6)', () => {
  it('accepts the four statuses by their code names', () => {
    for (const s of ['Draft', 'SudahDikirim', 'Tereksekusi', 'DiRollback']) expect(parseListQuery({ status: s }).status).toBe(s);
  });

  it.each([
    ['status', { status: 'Sudah Dikirim' }],
    ['status', { status: 'draft' }],
    ['dateField', { dateField: 'updated' }],
    ['sortBy', { sortBy: 'password' }],
    ['order', { order: 'sideways' }],
  ])('rejects an invalid %s', (field, q) => {
    expect(fieldsOf(q)).toEqual([field]);
  });
});

describe('dates (BR5.5)', () => {
  it('accepts valid dates, a leap day and the same day for both ends', () => {
    expect(parseListQuery({ dateFrom: '2028-02-29', dateTo: '2028-02-29' })).toMatchObject({ dateFrom: '2028-02-29', dateTo: '2028-02-29' });
  });

  it('rejects a non-existent date (30 February, 29 February of a common year) and other shapes', () => {
    expect(fieldsOf({ dateFrom: '2026-02-30' })).toEqual(['dateFrom']);
    expect(fieldsOf({ dateTo: '2027-02-29' })).toEqual(['dateTo']);
    expect(fieldsOf({ dateFrom: '02/03/2026' })).toEqual(['dateFrom']);
    expect(fieldsOf({ dateTo: '2026-1-1' })).toEqual(['dateTo']);
  });

  it('rejects dateFrom after dateTo', () => {
    expect(fieldsOf({ dateFrom: '2026-11-10', dateTo: '2026-11-09' })).toEqual(['dateFrom']);
  });
});

describe('page (BR5.7)', () => {
  it('accepts 1 and 100000 and rejects 0, negative, fractions, text and 100001', () => {
    expect(parseListQuery({ page: '1' }).page).toBe(1);
    expect(parseListQuery({ page: '100000' }).page).toBe(100000);
    for (const bad of ['0', '-1', '2.5', 'abc', '100001', '1e3']) expect(fieldsOf({ page: bad }), bad).toEqual(['page']);
  });
});

describe('collecting problems (BR5.15)', () => {
  it('reports every bad field at once, in one ValidationError, without echoing the values', () => {
    let err: ValidationError | undefined;
    try {
      parseListQuery({ search: 'x'.repeat(201), status: 'RAHASIA123', dateFrom: 'nope', sortBy: 'x', order: 'y', page: '0', dateField: 'z' });
    } catch (e) {
      err = e as ValidationError;
    }
    expect(err).toBeInstanceOf(ValidationError);
    expect([...(err as ValidationError).fields].sort()).toEqual(['dateField', 'dateFrom', 'order', 'page', 'search', 'sortBy', 'status']);
    expect((err as ValidationError).message).not.toMatch(/RAHASIA123/);
  });

  it('takes the first value of a repeated parameter and ignores empty values', () => {
    expect(parseListQuery({ status: ['Draft', 'bogus'] }).status).toBe('Draft');
    expect(parseListQuery({ status: '', page: '' }).page).toBe(1);
  });
});
