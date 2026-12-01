import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/errors';
import { INITIAL_STATUS, tabLabel } from '../../src/rules';
import { validateStepBody } from '../../src/stepRules';

function fieldsOf(fn: () => unknown): string[] {
  try {
    fn();
  } catch (e) {
    if (e instanceof ValidationError) return e.fields;
    throw e;
  }
  return [];
}

// BR1.1 (name and category mandatory, the error names every bad field) is now enforced by
// validateStepBody (BR2.1); the same behaviours are checked here against the new validator.
describe('step validation (BR1.1, extended by BR2.1)', () => {
  const lines = [{ lines: ['x'] }];

  it('accepts name and category and trims the name', () => {
    expect(
      validateStepBody({ name: ' Update Image ', category: 'Database', kind: 'forward', columns: lines }, 'create'),
    ).toMatchObject({ name: 'Update Image', category: 'Database' });
  });

  it('names both fields when both are empty', () => {
    expect(
      fieldsOf(() => validateStepBody({ name: '', category: '  ', kind: 'forward', columns: lines }, 'create')),
    ).toEqual(['name', 'category']);
  });

  it('names only name when only the name is empty', () => {
    expect(
      fieldsOf(() => validateStepBody({ name: '', category: 'Database', kind: 'forward', columns: lines }, 'create')),
    ).toEqual(['name']);
  });

  it('names only category when only the category is missing', () => {
    expect(fieldsOf(() => validateStepBody({ name: 'X', kind: 'forward', columns: lines }, 'create'))).toEqual([
      'category',
    ]);
  });

  it('rejects a non-object body', () => {
    expect(fieldsOf(() => validateStepBody(undefined, 'create'))).toEqual(['body']);
  });
});

describe('constants and labels (BR1.2, BR1.7)', () => {
  it('starts every DDCL as Draft', () => {
    expect(INITIAL_STATUS).toBe('Draft');
  });

  it('tab label follows the header date', () => {
    expect(tabLabel('2026-10-26')).toBe('2026-10-26');
    expect(tabLabel('2026-11-01')).toBe('2026-11-01');
  });

  it('tab label falls back when the date is empty', () => {
    expect(tabLabel(null, 'DDCL')).toBe('DDCL');
    expect(tabLabel('  ')).toBe('');
  });
});
