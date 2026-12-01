import type { ChecklistItem, Ddcl, LockInfo, RollbackItem, StepView } from '../../src/api';

export { bodyOf, callsTo, json, listItem, mockFetch } from '../u4/mock';

export const MINE: LockInfo = { lockedBy: 'admin Uji', lockExpiresAt: '2026-12-01T10:15:00.000Z', lockedByMe: true, renewEveryMs: 300_000 };
export const FREE: LockInfo = { lockedBy: null, lockExpiresAt: null, lockedByMe: false, renewEveryMs: 300_000 };
export const OTHER: LockInfo = { lockedBy: 'Budi', lockExpiresAt: '2026-12-01T10:15:00.000Z', lockedByMe: false, renewEveryMs: 300_000 };

export function stepView(over: Partial<StepView> = {}): StepView {
  return {
    id: 's1',
    name: 'Update Deployment',
    category: 'Database',
    kind: 'forward',
    columns: [{ label: 'Utama', lines: ['kubectl apply -f {file}'] }],
    attachments: [],
    ...over,
  };
}

export function item(over: Partial<ChecklistItem> = {}): ChecklistItem {
  return {
    id: 'c1',
    ddclId: 'd1',
    stepId: 's1',
    order: 1,
    source: 'step',
    parameterValues: null,
    step: stepView(),
    variables: ['file'],
    noRollback: false,
    rollbackItemId: null,
    ...over,
  };
}

export function rbItem(over: Partial<RollbackItem> = {}): RollbackItem {
  return {
    id: 'r1',
    ddclId: 'd1',
    checklistItemId: 'c1',
    order: 1,
    source: 'step',
    parameterValues: null,
    step: stepView({ id: 's1r', name: 'Undo Deployment', kind: 'rollback', columns: [{ label: null, lines: ['kubectl rollout undo {pod}'] }] }),
    variables: ['pod'],
    ...over,
  };
}

export const HEADER = {
  date: '2026-10-26',
  startDate: '2026-10-26',
  impactedSystem: 'CES',
  environment: 'PROD',
  phaseRelease: 'Phase 1',
  releaseObjective: 'Rilis uji',
  technicalChange: null,
};

/** A Draft the signed-in user holds the lock of, unless the test overrides it. */
export function ddclView(over: Partial<Ddcl> = {}): Ddcl {
  return {
    id: 'd1',
    title: 'DDCL Uji',
    status: 'Draft',
    createdBy: 'admin Uji',
    tabLabel: '2026-10-26',
    createdAt: '2026-12-01T09:00:00.000Z',
    familyId: 'd1',
    versionNumber: 1,
    parentDdclId: null,
    sentAt: null,
    executedAt: null,
    rolledBackAt: null,
    rollbackNote: null,
    releaseHeader: HEADER,
    lock: MINE,
    checklistItems: [],
    rollbackItems: [],
    versions: [{ id: 'd1', versionNumber: 1, title: 'DDCL Uji', status: 'Draft' }],
    capture: { columns: ['Step', 'Actual Time', 'Capture Before', 'Capture After'], rows: [] },
    ...over,
  };
}

/** A sent DDCL (read-only). */
export function sentView(over: Partial<Ddcl> = {}): Ddcl {
  return ddclView({
    status: 'Sudah Dikirim',
    sentAt: '2026-11-01T08:00:00.000Z',
    lock: FREE,
    versions: [{ id: 'd1', versionNumber: 1, title: 'DDCL Uji', status: 'Sudah Dikirim' }],
    ...over,
  });
}
