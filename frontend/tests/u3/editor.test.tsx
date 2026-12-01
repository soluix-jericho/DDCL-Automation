import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ddcl, Step } from '../../src/api';
import { DdclEditorScreen } from '../../src/screens/DdclEditorScreen';
import { bodyOf, callsTo, ddclView, item, json, mockFetch, rbItem } from './mock';

beforeEach(() => {
  vi.unstubAllGlobals();
});

const STEPS: Step[] = [
  { id: 's1', name: 'Update Deployment', category: 'Database', kind: 'forward', pairedRollbackStepId: null },
  { id: 'r9', name: 'Undo', category: 'Database', kind: 'rollback', pairedRollbackStepId: null },
];

/** Serves the DDCL from a variable so a test can change what the next GET returns. */
function serve(initial: Ddcl, routes: Record<string, () => Response | Promise<Response>> = {}, role: 'admin' | 'editor' | 'viewer' = 'editor') {
  const state = { ddcl: initial };
  const fetchMock = mockFetch(role, { 'GET /api/v1/ddcls/d1': () => json(200, state.ddcl), ...routes });
  return { state, fetchMock };
}

function open(props: Partial<React.ComponentProps<typeof DdclEditorScreen>> = {}) {
  return render(<DdclEditorScreen ddclId="d1" steps={STEPS} canWrite canDelete={false} onOpen={() => undefined} onClose={() => undefined} {...props} />);
}

describe('editor: reading', () => {
  it('shows the header, a variable input per {name}, the Belum ada rollback marker and the empty capture table', async () => {
    serve(ddclView({ checklistItems: [item({ noRollback: true })] }));
    open();
    expect(await screen.findByTestId('editor-title')).toHaveTextContent('DDCL Uji');
    expect(screen.getByTestId('edit-header-environment')).toHaveValue('PROD');
    expect(screen.getByTestId('item-c1-value-file')).toBeInTheDocument();
    expect(screen.getByTestId('item-c1-norollback')).toHaveTextContent('Belum ada rollback');
    const heads = within(screen.getByTestId('capture-table')).getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(['Step', 'Actual Time', 'Capture Before', 'Capture After']);
    expect(within(screen.getByTestId('capture-table')).queryAllByRole('row')).toHaveLength(1); // header row only
  });

  it('shows the rollback list separately, with its own variables', async () => {
    serve(ddclView({ checklistItems: [item()], rollbackItems: [rbItem()] }));
    open();
    expect(await screen.findByTestId('rb-r1-name')).toHaveTextContent('Undo Deployment');
    expect(screen.getByTestId('rb-r1-value-pod')).toBeInTheDocument();
    expect(screen.queryByTestId('item-c1-norollback')).not.toBeInTheDocument();
  });

  it('shows a load error with a way back when the DDCL cannot be read', async () => {
    mockFetch('editor', { 'GET /api/v1/ddcls/d1': () => json(404, { error: 'not_found', message: 'DDCL tidak ditemukan: d1' }) });
    const onClose = vi.fn();
    open({ onClose });
    expect(await screen.findByTestId('editor-load-error')).toHaveTextContent('DDCL tidak ditemukan');
    await userEvent.click(screen.getByTestId('editor-close'));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('editor: changing the checklist', () => {
  it('adds the chosen step (forward steps only) at the typed position', async () => {
    const { state, fetchMock } = serve(ddclView(), { 'POST /api/v1/ddcls/d1/checklist-items': () => json(201, { id: 'c1', order: 1, parameterValues: null }) });
    open();
    const select = await screen.findByTestId('add-step-select');
    expect(within(select).queryByText('Undo')).not.toBeInTheDocument();
    expect(screen.getByTestId('add-step-btn')).toBeDisabled();
    await userEvent.selectOptions(select, 's1');
    await userEvent.type(screen.getByTestId('add-step-position'), '2');
    state.ddcl = ddclView({ checklistItems: [item()] });
    await userEvent.click(screen.getByTestId('add-step-btn'));
    expect(bodyOf(callsTo(fetchMock, 'POST', '/api/v1/ddcls/d1/checklist-items')[0])).toEqual({ stepId: 's1', order: 2 });
    expect(await screen.findByTestId('item-c1')).toBeInTheDocument();
  });

  it('keeps each value typed in its own row and saves the whole values object of that row only', async () => {
    const two = [item({ id: 'c1', order: 1 }), item({ id: 'c2', order: 2, parameterValues: { file: 'lama' } })];
    const { fetchMock } = serve(ddclView({ checklistItems: two }), {
      'PATCH /api/v1/ddcls/d1/checklist-items/c1': () => json(200, { id: 'c1', order: 1, parameterValues: { file: 'baru' } }),
    });
    open();
    await userEvent.type(await screen.findByTestId('item-c1-value-file'), 'baru');
    expect(screen.getByTestId('item-c2-value-file')).toHaveValue('lama');
    await userEvent.click(screen.getByTestId('item-c1-save'));
    const calls = callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1/checklist-items/c1');
    expect(calls).toHaveLength(1);
    expect(bodyOf(calls[0])).toEqual({ parameterValues: { file: 'baru' } });
    expect(callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1/checklist-items/c2')).toHaveLength(0);
  });

  it('move up, move down, duplicate and delete call the right routes', async () => {
    const two = [item({ id: 'c1', order: 1 }), item({ id: 'c2', order: 2 })];
    const { fetchMock } = serve(ddclView({ checklistItems: two }), {
      'PATCH /api/v1/ddcls/d1/checklist-items/c1': () => json(200, { id: 'c1', order: 2, parameterValues: null }),
      'PATCH /api/v1/ddcls/d1/checklist-items/c2': () => json(200, { id: 'c2', order: 1, parameterValues: null }),
      'POST /api/v1/ddcls/d1/checklist-items/c1/duplicate': () => json(201, { id: 'c3', order: 2, parameterValues: null }),
      'DELETE /api/v1/ddcls/d1/checklist-items/c2': () => new Response(null, { status: 204 }),
    });
    open();
    expect(await screen.findByTestId('item-c1-up')).toBeDisabled();
    expect(screen.getByTestId('item-c2-down')).toBeDisabled();
    await userEvent.click(screen.getByTestId('item-c1-down'));
    expect(bodyOf(callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1/checklist-items/c1')[0])).toEqual({ order: 2 });
    await userEvent.click(screen.getByTestId('item-c2-up'));
    expect(bodyOf(callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1/checklist-items/c2')[0])).toEqual({ order: 1 });
    await userEvent.click(screen.getByTestId('item-c1-dup'));
    expect(callsTo(fetchMock, 'POST', '/api/v1/ddcls/d1/checklist-items/c1/duplicate')).toHaveLength(1);
    await userEvent.click(screen.getByTestId('item-c2-del'));
    expect(callsTo(fetchMock, 'DELETE', '/api/v1/ddcls/d1/checklist-items/c2')).toHaveLength(1);
  });

  it('deleting a row makes its paired rollback row disappear after the reload', async () => {
    const { state } = serve(ddclView({ checklistItems: [item()], rollbackItems: [rbItem()] }), {
      'DELETE /api/v1/ddcls/d1/checklist-items/c1': () => new Response(null, { status: 204 }),
    });
    open();
    expect(await screen.findByTestId('rb-r1')).toBeInTheDocument();
    const del = await screen.findByTestId('item-c1-del'); // appears once the screen holds the lock
    state.ddcl = ddclView();
    await userEvent.click(del);
    await vi.waitFor(() => expect(screen.queryByTestId('rb-r1')).not.toBeInTheDocument());
    expect(screen.queryByTestId('item-c1')).not.toBeInTheDocument();
  });

  it('rollback rows can be reordered, filled and deleted on their own', async () => {
    const { fetchMock } = serve(ddclView({ checklistItems: [item()], rollbackItems: [rbItem({ id: 'r1', order: 1 }), rbItem({ id: 'r2', order: 2, checklistItemId: null })] }), {
      'PATCH /api/v1/ddcls/d1/rollback-items/r2': () => json(200, { id: 'r2', order: 1, parameterValues: null }),
      'DELETE /api/v1/ddcls/d1/rollback-items/r1': () => new Response(null, { status: 204 }),
    });
    open();
    await userEvent.click(await screen.findByTestId('rb-r2-up'));
    expect(bodyOf(callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1/rollback-items/r2')[0])).toEqual({ order: 1 });
    await userEvent.click(screen.getByTestId('rb-r1-del'));
    expect(callsTo(fetchMock, 'DELETE', '/api/v1/ddcls/d1/rollback-items/r1')).toHaveLength(1);
  });

  it('installing a bundle without rollback tells the person; one with rollback does not', async () => {
    const { fetchMock } = serve(ddclView(), {
      'GET /api/v1/bundles': () => json(200, [{ id: 'b1', name: 'Paket Buka', category: null, forwardCount: 1, rollbackCount: 0 }]),
      'POST /api/v1/ddcls/d1/bundle-items': () => json(201, { added: 1, rollbackAdded: 0, bundleHasNoRollback: true }),
    });
    open();
    await userEvent.selectOptions(await screen.findByTestId('bundle-select'), 'b1');
    await userEvent.click(screen.getByTestId('bundle-add-btn'));
    expect(await screen.findByTestId('bundle-notice')).toHaveTextContent('tidak punya rangkaian rollback');
    expect(bodyOf(callsTo(fetchMock, 'POST', '/api/v1/ddcls/d1/bundle-items')[0])).toEqual({ bundleId: 'b1' });
  });
});

describe('editor: header and errors', () => {
  it('a 400 on the header names every field and the typed values stay', async () => {
    serve(ddclView(), {
      'PATCH /api/v1/ddcls/d1': () => json(400, { error: 'validation_error', message: 'Field belum valid', fields: ['environment', 'phaseRelease'] }),
    });
    open();
    const env = await screen.findByTestId('edit-header-environment');
    await userEvent.clear(env);
    await userEvent.type(screen.getByTestId('edit-header-title'), ' baru');
    await userEvent.click(screen.getByTestId('header-save'));
    expect(await screen.findByTestId('edit-error-environment')).toBeInTheDocument();
    expect(screen.getByTestId('edit-error-phaseRelease')).toBeInTheDocument();
    expect(screen.getByTestId('edit-header-title')).toHaveValue('DDCL Uji baru');
    expect(env).toHaveValue('');
  });

  it('saving the header sends the title only when it changed (derived version titles can exceed 200 characters)', async () => {
    const { fetchMock } = serve(ddclView(), { 'PATCH /api/v1/ddcls/d1': () => json(200, ddclView()) });
    open();
    const env = await screen.findByTestId('edit-header-environment');
    await userEvent.type(env, 'x');
    await userEvent.click(screen.getByTestId('header-save'));
    await screen.findByTestId('header-save');
    const [first] = callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1');
    expect(bodyOf(first)).not.toHaveProperty('title');
    await userEvent.type(screen.getByTestId('edit-header-title'), ' baru');
    await userEvent.click(screen.getByTestId('header-save'));
    const calls = callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1');
    expect(bodyOf(calls[calls.length - 1])).toHaveProperty('title', 'DDCL Uji baru');
  });

  it('a 503 says the server is busy and keeps the typed values', async () => {
    serve(ddclView({ checklistItems: [item()] }), {
      'PATCH /api/v1/ddcls/d1/checklist-items/c1': () => json(503, { error: 'service_busy', message: 'x' }, { 'Retry-After': '2' }),
    });
    open();
    await userEvent.type(await screen.findByTestId('item-c1-value-file'), 'isi-saya');
    await userEvent.click(screen.getByTestId('item-c1-save'));
    expect(await screen.findByTestId('editor-error')).toHaveTextContent('Server sedang sibuk');
    expect(screen.getByTestId('item-c1-value-file')).toHaveValue('isi-saya');
  });

  it('a viewer sees everything but no write control', async () => {
    serve(ddclView({ lock: { lockedBy: null, lockExpiresAt: null, lockedByMe: false, renewEveryMs: 1 }, checklistItems: [item()], rollbackItems: [rbItem()] }), {}, 'viewer');
    open({ canWrite: false });
    expect(await screen.findByTestId('compose-readonly')).toBeInTheDocument();
    for (const id of ['add-step-btn', 'header-save', 'item-c1-save', 'item-c1-del', 'status-submit', 'new-version', 'delete-open']) {
      expect(screen.queryByTestId(id), id).not.toBeInTheDocument();
    }
    expect(screen.getByTestId('edit-header-environment')).toHaveAttribute('readonly');
  });
});
