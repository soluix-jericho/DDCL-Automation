import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DdclEditorScreen } from '../../src/screens/DdclEditorScreen';
import { callsTo, ddclView, FREE, item, json, MINE, mockFetch, OTHER } from './mock';

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.useRealTimers();
});

const props = { ddclId: 'd1', steps: [], canWrite: true, canDelete: false, onOpen: () => undefined, onClose: () => undefined };

describe('edit lock on the screen (AC6.1.1, AC6.1.2, BR3.9)', () => {
  it('opens in read mode with the holder\'s name when someone else holds the lock, and does not write', async () => {
    const fetchMock = mockFetch('editor', { 'GET /api/v1/ddcls/d1': () => json(200, ddclView({ lock: OTHER, checklistItems: [item()] })) });
    render(<DdclEditorScreen {...props} />);
    expect(await screen.findByTestId('lock-readonly-notice')).toHaveTextContent('Budi');
    for (const id of ['add-step-btn', 'header-save', 'item-c1-save', 'item-c1-del']) expect(screen.queryByTestId(id), id).not.toBeInTheDocument();
    expect(screen.getByTestId('edit-header-title')).toHaveAttribute('readonly');
    expect(callsTo(fetchMock, 'POST', '/api/v1/ddcls/d1/lock')).toHaveLength(0);
  });

  it('takes a free lock when it opens and then allows editing', async () => {
    const fetchMock = mockFetch('editor', {
      'GET /api/v1/ddcls/d1': () => json(200, ddclView({ lock: FREE })),
      'POST /api/v1/ddcls/d1/lock': () => json(200, { ...MINE }),
    });
    render(<DdclEditorScreen {...props} />);
    expect(await screen.findByTestId('header-save')).toBeInTheDocument();
    expect(callsTo(fetchMock, 'POST', '/api/v1/ddcls/d1/lock')).toHaveLength(1);
  });

  it('renews every renewEveryMs while open, warns after two failures in a row, and recovers on success', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let fail = false;
    const fetchMock = mockFetch('editor', {
      'GET /api/v1/ddcls/d1': () => json(200, ddclView({ lock: { ...MINE, renewEveryMs: 1000 } })),
      'POST /api/v1/ddcls/d1/lock': () => (fail ? json(500, { error: 'internal_error' }) : json(200, MINE)),
    });
    render(<DdclEditorScreen {...props} />);
    await screen.findByTestId('header-save');
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(callsTo(fetchMock, 'POST', '/api/v1/ddcls/d1/lock')).toHaveLength(1);
    fail = true;
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(screen.queryByTestId('lock-warning')).not.toBeInTheDocument(); // one failure is tolerated
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(await screen.findByTestId('lock-warning')).toBeInTheDocument();
    fail = false;
    await act(async () => void vi.advanceTimersByTime(1000));
    await vi.waitFor(() => expect(screen.queryByTestId('lock-warning')).not.toBeInTheDocument());
  });

  it('shows the read mode when a renewal finds that someone else took the lock', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    mockFetch('editor', {
      'GET /api/v1/ddcls/d1': () => json(200, ddclView({ lock: { ...MINE, renewEveryMs: 1000 } })),
      'POST /api/v1/ddcls/d1/lock': () => json(409, { error: 'locked_by_other', message: 'x', lockedBy: 'Budi', lockExpiresAt: null }),
    });
    render(<DdclEditorScreen {...props} />);
    await screen.findByTestId('header-save');
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(await screen.findByTestId('lock-readonly-notice')).toHaveTextContent('Budi');
  });

  it('a save refused with lock_required shows the banner, keeps the typed values and does not save again by itself', async () => {
    const fetchMock = mockFetch('editor', {
      'GET /api/v1/ddcls/d1': () => json(200, ddclView()),
      'PATCH /api/v1/ddcls/d1': () => json(409, { error: 'lock_required', message: 'Lock habis' }),
      'POST /api/v1/ddcls/d1/lock': () => json(200, MINE),
    });
    render(<DdclEditorScreen {...props} />);
    const title = await screen.findByTestId('edit-header-title');
    await userEvent.type(title, ' revisi');
    await userEvent.click(screen.getByTestId('header-save'));
    expect(await screen.findByTestId('lock-lost-banner')).toHaveTextContent('Lock habis atau diambil orang lain');
    expect(screen.getByTestId('edit-header-title')).toHaveValue('DDCL Uji revisi');
    expect(screen.queryByTestId('header-save')).not.toBeInTheDocument(); // read mode until the lock is back
    expect(callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1')).toHaveLength(1);
    await userEvent.click(screen.getByTestId('lock-retake'));
    const save = await screen.findByTestId('header-save');
    expect(callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1')).toHaveLength(1); // still no automatic re-save
    expect(screen.getByTestId('edit-header-title')).toHaveValue('DDCL Uji revisi');
    await userEvent.click(save);
    expect(callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1')).toHaveLength(2); // only the person pressed Simpan again
  });

  it('releases the lock when the screen closes', async () => {
    const fetchMock = mockFetch('editor', {
      'GET /api/v1/ddcls/d1': () => json(200, ddclView()),
      'DELETE /api/v1/ddcls/d1/lock': () => new Response(null, { status: 204 }),
    });
    const { unmount } = render(<DdclEditorScreen {...props} />);
    await screen.findByTestId('header-save');
    unmount();
    await vi.waitFor(() => expect(callsTo(fetchMock, 'DELETE', '/api/v1/ddcls/d1/lock')).toHaveLength(1));
  });

  it('a free lock that someone else grabs first turns into read mode; a server error on taking it shows the lost banner', async () => {
    mockFetch('editor', {
      'GET /api/v1/ddcls/d1': () => json(200, ddclView({ lock: FREE })),
      'POST /api/v1/ddcls/d1/lock': () => json(409, { error: 'locked_by_other', message: 'x', lockedBy: 'Citra', lockExpiresAt: '2026-12-01T10:15:00.000Z' }),
    });
    const first = render(<DdclEditorScreen {...props} />);
    expect(await screen.findByTestId('lock-readonly-notice')).toHaveTextContent('Citra');
    first.unmount();
    mockFetch('editor', {
      'GET /api/v1/ddcls/d1': () => json(200, ddclView({ lock: FREE })),
      'POST /api/v1/ddcls/d1/lock': () => json(500, { error: 'internal_error' }),
    });
    render(<DdclEditorScreen {...props} />);
    expect(await screen.findByTestId('lock-lost-banner')).toBeInTheDocument();
  });

  it('a save refused with locked_by_other shows who has the lock', async () => {
    mockFetch('editor', {
      'GET /api/v1/ddcls/d1': () => json(200, ddclView({ checklistItems: [item()] })),
      'DELETE /api/v1/ddcls/d1/checklist-items/c1': () => json(409, { error: 'locked_by_other', message: 'x', lockedBy: 'Dedi' }),
    });
    render(<DdclEditorScreen {...props} />);
    await userEvent.click(await screen.findByTestId('item-c1-del'));
    expect(await screen.findByTestId('lock-readonly-notice')).toHaveTextContent('Dedi');
  });
});
