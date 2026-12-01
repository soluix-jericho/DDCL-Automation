import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ddcl } from '../../src/api';
import { DdclEditorScreen } from '../../src/screens/DdclEditorScreen';
import { bodyOf, callsTo, ddclView, FREE, json, mockFetch, sentView } from './mock';

beforeEach(() => {
  vi.unstubAllGlobals();
});

const props = { ddclId: 'd1', steps: [], canWrite: true, canDelete: false, onOpen: () => undefined, onClose: () => undefined };
const release = () => new Response(null, { status: 204 });

function serve(initial: Ddcl, routes: Record<string, () => Response> = {}) {
  const state = { ddcl: initial };
  const fetchMock = mockFetch('editor', { 'GET /api/v1/ddcls/d1': () => json(200, state.ddcl), 'DELETE /api/v1/ddcls/d1/lock': release, ...routes });
  return { state, fetchMock };
}

describe('status buttons and dates (AC3.1.1)', () => {
  it('shows only the button of the current status and a read-only notice once sent', async () => {
    serve(ddclView());
    const { unmount } = render(<DdclEditorScreen {...props} />);
    expect(await screen.findByTestId('status-submit')).toHaveTextContent('Tandai Sudah Dikirim');
    expect(screen.queryByTestId('status-execute')).not.toBeInTheDocument();
    expect(screen.queryByTestId('editor-readonly')).not.toBeInTheDocument();
    unmount();
    serve(sentView());
    render(<DdclEditorScreen {...props} />);
    expect(await screen.findByTestId('status-execute')).toBeInTheDocument();
    expect(screen.queryByTestId('status-submit')).not.toBeInTheDocument();
    expect(screen.getByTestId('editor-readonly')).toBeInTheDocument();
    expect(screen.queryByTestId('header-save')).not.toBeInTheDocument();
  });

  it('submit sends an empty body (automatic date), then shows the new status with its date filled in', async () => {
    const { state, fetchMock } = serve(ddclView(), { 'POST /api/v1/ddcls/d1/submit': () => json(200, sentView()) });
    render(<DdclEditorScreen {...props} />);
    const btn = await screen.findByTestId('status-submit');
    state.ddcl = sentView();
    await userEvent.click(btn);
    expect(bodyOf(callsTo(fetchMock, 'POST', '/api/v1/ddcls/d1/submit')[0])).toEqual({});
    expect(await screen.findByTestId('editor-status')).toHaveTextContent('Sudah Dikirim');
    expect(screen.getByTestId('date-sentAt')).toHaveValue('2026-11-01T08:00');
  });

  it('a date typed before confirming is sent; the rollback note is optional and sent when typed', async () => {
    const executed = sentView({ status: 'Tereksekusi', executedAt: '2026-11-02T00:00:00.000Z' });
    const { state, fetchMock } = serve(sentView(), { 'POST /api/v1/ddcls/d1/execute': () => json(200, executed), 'POST /api/v1/ddcls/d1/rollback': () => json(200, executed) });
    render(<DdclEditorScreen {...props} />);
    await screen.findByTestId('status-execute');
    fireEvent.change(screen.getByTestId('status-date-input'), { target: { value: '2026-11-02T09:30' } });
    state.ddcl = executed;
    await userEvent.click(screen.getByTestId('status-execute'));
    expect(bodyOf(callsTo(fetchMock, 'POST', '/api/v1/ddcls/d1/execute')[0])).toEqual({ executedAt: '2026-11-02T09:30:00Z' });
    await userEvent.type(await screen.findByTestId('rollback-note-input'), 'gagal uji');
    await userEvent.click(screen.getByTestId('status-rollback'));
    expect(bodyOf(callsTo(fetchMock, 'POST', '/api/v1/ddcls/d1/rollback')[0])).toEqual({ rollbackNote: 'gagal uji' });
  });

  it('a 409 status_conflict shows the current status instead of failing silently', async () => {
    serve(sentView(), { 'POST /api/v1/ddcls/d1/execute': () => json(409, { error: 'status_conflict', message: 'Status DDCL saat ini Tereksekusi.', status: 'Tereksekusi' }) });
    render(<DdclEditorScreen {...props} />);
    await userEvent.click(await screen.findByTestId('status-execute'));
    expect(await screen.findByTestId('editor-error')).toHaveTextContent('Status DDCL saat ini Tereksekusi');
  });

  it('corrects a reached date through PATCH /dates, sending only the reached dates', async () => {
    const executed = sentView({ status: 'Tereksekusi', executedAt: '2026-11-02T00:00:00.000Z' });
    const { fetchMock } = serve(executed, { 'PATCH /api/v1/ddcls/d1/dates': () => json(200, executed) });
    render(<DdclEditorScreen {...props} />);
    const input = await screen.findByTestId('date-executedAt');
    expect(screen.queryByTestId('date-rolledBackAt')).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: '2026-11-03T10:00' } });
    await userEvent.click(screen.getByTestId('dates-save'));
    expect(bodyOf(callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1/dates')[0])).toEqual({ sentAt: '2026-11-01T08:00:00Z', executedAt: '2026-11-03T10:00:00Z' });
  });

  it('a 400 on dates names the clashing pair', async () => {
    serve(sentView(), { 'PATCH /api/v1/ddcls/d1/dates': () => json(400, { error: 'validation_error', message: 'sentAt tidak boleh lebih akhir dari executedAt', fields: ['sentAt', 'executedAt'] }) });
    render(<DdclEditorScreen {...props} />);
    await userEvent.click(await screen.findByTestId('dates-save'));
    expect(await screen.findByTestId('editor-error')).toHaveTextContent('sentAt tidak boleh lebih akhir');
    expect(screen.getByTestId('editor-error-fields')).toHaveTextContent('sentAt, executedAt');
  });

  it('shows the rollback note of a rolled back DDCL', async () => {
    serve(sentView({ status: 'Di-rollback', executedAt: '2026-11-02T00:00:00.000Z', rolledBackAt: '2026-11-03T00:00:00.000Z', rollbackNote: 'balik karena galat', lock: FREE }));
    render(<DdclEditorScreen {...props} />);
    expect(await screen.findByTestId('rollback-note')).toHaveTextContent('balik karena galat');
    expect(screen.queryByTestId('status-rollback')).not.toBeInTheDocument(); // final status: no button
  });
});
