import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DdclEditorScreen } from '../../src/screens/DdclEditorScreen';
import { callsTo, ddclView, json, mockFetch, sentView } from './mock';

beforeEach(() => {
  vi.unstubAllGlobals();
});

const base = { ddclId: 'd1', steps: [], canWrite: true, canDelete: false };
const release = () => new Response(null, { status: 204 });

const FAMILY = [
  { id: 'd1', versionNumber: 1, title: 'DDCL Uji', status: 'Sudah Dikirim' as const },
  { id: 'd2', versionNumber: 2, title: 'DDCL Uji v2', status: 'Draft' as const },
];

describe('versions (AC3.2.1, AC3.2.2)', () => {
  it('lists every version from the first to the last and opens the one picked', async () => {
    mockFetch('editor', { 'GET /api/v1/ddcls/d1': () => json(200, sentView({ versions: FAMILY })) });
    const onOpen = vi.fn();
    render(<DdclEditorScreen {...base} onOpen={onOpen} onClose={() => undefined} />);
    const select = await screen.findByTestId('version-select');
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual([
      'v1 — DDCL Uji (Sudah Dikirim)',
      'v2 — DDCL Uji v2 (Draft)',
    ]);
    await userEvent.selectOptions(select, 'd2');
    expect(onOpen).toHaveBeenCalledWith('d2');
  });

  it('Buat Versi Baru posts and opens the new Draft; it is not offered on a Draft', async () => {
    const fetchMock = mockFetch('editor', {
      'GET /api/v1/ddcls/d1': () => json(200, sentView({ versions: FAMILY })),
      'POST /api/v1/ddcls/d1/versions': () => json(201, ddclView({ id: 'd2', title: 'DDCL Uji v2', versionNumber: 2 })),
    });
    const onOpen = vi.fn();
    render(<DdclEditorScreen {...base} onOpen={onOpen} onClose={() => undefined} />);
    await userEvent.click(await screen.findByTestId('new-version'));
    expect(callsTo(fetchMock, 'POST', '/api/v1/ddcls/d1/versions')).toHaveLength(1);
    await vi.waitFor(() => expect(onOpen).toHaveBeenCalledWith('d2'));
  });

  it('shows no new-version button on a Draft', async () => {
    mockFetch('editor', { 'GET /api/v1/ddcls/d1': () => json(200, ddclView()), 'DELETE /api/v1/ddcls/d1/lock': release });
    render(<DdclEditorScreen {...base} onOpen={() => undefined} onClose={() => undefined} />);
    await screen.findByTestId('header-save');
    expect(screen.queryByTestId('new-version')).not.toBeInTheDocument();
  });

  it('a 409 newer_version_exists links to the latest version', async () => {
    mockFetch('editor', {
      'GET /api/v1/ddcls/d1': () => json(200, sentView({ versions: FAMILY })),
      'POST /api/v1/ddcls/d1/versions': () => json(409, { error: 'newer_version_exists', message: 'Sudah ada versi yang lebih baru.', latestId: 'd2' }),
    });
    const onOpen = vi.fn();
    render(<DdclEditorScreen {...base} onOpen={onOpen} onClose={() => undefined} />);
    await userEvent.click(await screen.findByTestId('new-version'));
    expect(await screen.findByTestId('editor-error')).toHaveTextContent('Sudah ada versi yang lebih baru');
    await userEvent.click(screen.getByTestId('open-latest'));
    expect(onOpen).toHaveBeenCalledWith('d2');
  });
});

describe('delete (BR3.16)', () => {
  it('is visible to an admin on a Draft only, asks for confirmation naming the title, then deletes and closes', async () => {
    const fetchMock = mockFetch('admin', {
      'GET /api/v1/ddcls/d1': () => json(200, ddclView()),
      'DELETE /api/v1/ddcls/d1': () => new Response(null, { status: 204 }),
      'DELETE /api/v1/ddcls/d1/lock': release,
    });
    const onClose = vi.fn();
    render(<DdclEditorScreen {...base} canDelete onOpen={() => undefined} onClose={onClose} />);
    await userEvent.click(await screen.findByTestId('delete-open'));
    expect(screen.getByTestId('delete-dialog')).toHaveTextContent('Hapus DDCL "DDCL Uji"');
    expect(callsTo(fetchMock, 'DELETE', '/api/v1/ddcls/d1')).toHaveLength(0);
    await userEvent.click(screen.getByTestId('delete-confirm'));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(callsTo(fetchMock, 'DELETE', '/api/v1/ddcls/d1')).toHaveLength(1);
  });

  it('cancelling the confirmation deletes nothing; editors and sent DDCLs have no delete button', async () => {
    const fetchMock = mockFetch('admin', { 'GET /api/v1/ddcls/d1': () => json(200, ddclView()), 'DELETE /api/v1/ddcls/d1/lock': release });
    const { unmount } = render(<DdclEditorScreen {...base} canDelete onOpen={() => undefined} onClose={() => undefined} />);
    await userEvent.click(await screen.findByTestId('delete-open'));
    await userEvent.click(screen.getByTestId('delete-cancel'));
    expect(screen.queryByTestId('delete-dialog')).not.toBeInTheDocument();
    expect(callsTo(fetchMock, 'DELETE', '/api/v1/ddcls/d1')).toHaveLength(0);
    unmount();
    mockFetch('editor', { 'GET /api/v1/ddcls/d1': () => json(200, ddclView()), 'DELETE /api/v1/ddcls/d1/lock': release });
    const second = render(<DdclEditorScreen {...base} canDelete={false} onOpen={() => undefined} onClose={() => undefined} />);
    await screen.findByTestId('header-save');
    expect(screen.queryByTestId('delete-open')).not.toBeInTheDocument();
    second.unmount();
    mockFetch('admin', { 'GET /api/v1/ddcls/d1': () => json(200, sentView()) });
    render(<DdclEditorScreen {...base} canDelete onOpen={() => undefined} onClose={() => undefined} />);
    await screen.findByTestId('editor-readonly');
    expect(screen.queryByTestId('delete-open')).not.toBeInTheDocument();
  });
});
