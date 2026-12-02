import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import type { Role } from '../../src/api';
import { ddclView } from '../u3/mock';
import { callsTo, Handler, json, me, mockFetch, page, queryOf, row } from './mock';

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.useRealTimers();
});

const LIST = 'GET /api/v1/ddcls';

/** Opens the app as `role`; the Dashboard is the first screen, so nothing else needs to be clicked. */
async function open(role: Role, list: Handler, extra: Record<string, Handler> = {}) {
  const fetchMock = mockFetch(role, { [LIST]: list, ...extra });
  render(<App />);
  return fetchMock;
}

describe('table (AC5.1.1, BR5.1, BR5.8, BR5.10)', () => {
  it('shows title, creator, created and sent dates, status as text and the step summary', async () => {
    await open('viewer', () =>
      json(
        200,
        page([
          row({
            id: 'a',
            title: 'Rilis November',
            createdByName: 'Dewi',
            status: 'Sudah Dikirim',
            createdAt: '2026-11-02T03:00:00.000Z',
            sentAt: '2026-11-05T17:30:00.000Z',
            stepCount: 5,
            stepNames: ['Satu', 'Dua', 'Tiga'],
          }),
        ]),
      ),
    );
    const tr = await screen.findByTestId('row-a');
    const cells = within(tr).getAllByRole('cell');
    expect(cells[0]).toHaveTextContent('Rilis November');
    expect(cells[1]).toHaveTextContent('Dewi');
    expect(cells[2]).toHaveTextContent('2026-11-02');
    expect(cells[3]).toHaveTextContent('2026-11-06'); // 17:30Z is already the next day in Asia/Jakarta
    expect(cells[4]).toHaveTextContent('Sudah Dikirim');
    expect(cells[5]).toHaveTextContent('5 step: Satu, Dua, Tiga +2 lainnya');
  });

  it('shows "—" for an empty sent date and the step summary variants (none, one, all shown)', async () => {
    await open('viewer', () =>
      json(
        200,
        page([
          row({ id: 'a', stepCount: 0 }),
          row({ id: 'b', stepCount: 1, stepNames: ['Cuma satu'] }),
          row({ id: 'c', stepCount: 3, stepNames: ['A', 'B', 'C'] }),
        ]),
      ),
    );
    const cell = async (id: string, i: number) =>
      within(await screen.findByTestId(`row-${id}`)).getAllByRole('cell')[i]!;
    expect(await cell('a', 3)).toHaveTextContent('—');
    expect(await cell('a', 5)).toHaveTextContent('Belum ada step');
    expect(await cell('b', 5)).toHaveTextContent('1 step: Cuma satu');
    expect(await cell('b', 5)).not.toHaveTextContent('lainnya');
    expect(await cell('c', 5)).toHaveTextContent('3 step: A, B, C');
    expect(await cell('c', 5)).not.toHaveTextContent('lainnya');
  });

  it('puts the full title in a title attribute and renders a title with markup as plain text', async () => {
    const evil = '<script>window.__pwned = 1</script><b>tebal</b>';
    await open('viewer', () =>
      json(
        200,
        page([
          row({ id: 'x', title: evil, stepNames: ['<img src=x onerror=alert(1)>'], stepCount: 1 }),
        ]),
      ),
    );
    const title = await screen.findByTestId('title-x');
    expect(title).toHaveTextContent(evil);
    expect(title).toHaveAttribute('title', evil);
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('b')).toBeNull();
    expect(document.querySelector('img')).toBeNull();
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });

  it('shows a loading indicator first, then the rows', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    await open('viewer', async () => {
      await gate;
      return json(200, page([row({ id: 'a' })]));
    });
    expect(await screen.findByTestId('dash-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('dash-table')).not.toBeInTheDocument();
    release();
    expect(await screen.findByTestId('row-a')).toBeInTheDocument();
    expect(screen.queryByTestId('dash-loading')).not.toBeInTheDocument();
  });
});

describe('failure and empty states (BR5.2, BR5.12)', () => {
  it('shows a failure message with "Coba lagi", keeps the chosen filter, and retries', async () => {
    let ok = false;
    const fetchMock = await open('viewer', () =>
      ok ? json(200, page([row({ id: 'a' })])) : json(500, { error: 'internal_error' }),
    );
    await screen.findByTestId('dash-error'); // first load fails
    expect(screen.getByTestId('dash-error')).toHaveTextContent('Gagal memuat rekap');
    expect(screen.queryByTestId('dash-empty')).not.toBeInTheDocument();
    ok = true;
    await userEvent.selectOptions(screen.getByTestId('dash-status'), 'Draft');
    await screen.findByTestId('row-a');
    ok = false;
    await userEvent.selectOptions(screen.getByTestId('dash-status'), 'Tereksekusi');
    await screen.findByTestId('dash-error');
    expect(screen.getByTestId('dash-status')).toHaveValue('Tereksekusi'); // the filter did not vanish
    ok = true;
    await userEvent.click(screen.getByTestId('dash-retry'));
    expect(await screen.findByTestId('row-a')).toBeInTheDocument();
    expect(queryOf(fetchMock.mock.calls, 3)).toMatchObject({ status: 'Tereksekusi' });
  });

  it('says there is no DDCL yet, with a create button that opens Susun DDCL, for an editor', async () => {
    await open('editor', () => json(200, page([])));
    expect(await screen.findByTestId('dash-empty')).toHaveTextContent('Belum ada DDCL');
    await userEvent.click(screen.getByTestId('dash-create-first'));
    expect(await screen.findByTestId('screen-compose')).toBeInTheDocument();
  });

  it('shows the same message without the button for a viewer', async () => {
    await open('viewer', () => json(200, page([])));
    expect(await screen.findByTestId('dash-empty')).toHaveTextContent('Belum ada DDCL');
    expect(screen.queryByTestId('dash-create-first')).not.toBeInTheDocument();
  });

  it('says nothing matches when a filter is active, and "Hapus semua filter" clears them all', async () => {
    const fetchMock = await open('admin', (_i, url) =>
      json(200, page(url?.searchParams.get('status') ? [] : [row({ id: 'a' })])),
    );
    await screen.findByTestId('row-a');
    await userEvent.type(screen.getByTestId('dash-from'), '2026-11-01');
    await userEvent.selectOptions(screen.getByTestId('dash-status'), 'DiRollback');
    expect(await screen.findByTestId('dash-no-match')).toHaveTextContent(
      'Tidak ada DDCL yang cocok',
    );
    expect(screen.queryByTestId('dash-empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dash-create-first')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('dash-clear-filters'));
    expect(await screen.findByTestId('row-a')).toBeInTheDocument();
    expect(screen.getByTestId('dash-status')).toHaveValue('');
    expect(screen.getByTestId('dash-from')).toHaveValue('');
    const last =
      fetchMock.mock.calls.filter(([u]) => new URL(String(u)).pathname === '/api/v1/ddcls').length -
      1;
    expect(queryOf(fetchMock.mock.calls, last)).not.toHaveProperty('status');
    expect(queryOf(fetchMock.mock.calls, last)).not.toHaveProperty('dateFrom');
  });

  it('keeps the table and the typed values when the server answers 400, and names the field', async () => {
    let bad = false;
    await open('viewer', () =>
      bad
        ? json(400, { error: 'validation_error', message: 'x', fields: ['dateFrom'] })
        : json(200, page([row({ id: 'a' })])),
    );
    await screen.findByTestId('row-a');
    bad = true;
    fireEvent.change(screen.getByTestId('dash-from'), { target: { value: '2026-11-10' } });
    expect(await screen.findByTestId('dash-filter-error')).toHaveTextContent('dateFrom');
    expect(screen.getByTestId('dash-from')).toHaveValue('2026-11-10');
    expect(screen.getByTestId('row-a')).toBeInTheDocument();
  });

  it('shows the time of the last load and reloads on "Muat ulang"', async () => {
    const fetchMock = await open('viewer', () => json(200, page([row({ id: 'a' })])));
    await screen.findByTestId('row-a');
    expect(screen.getByTestId('dash-loaded-at')).toHaveTextContent(
      /Dimuat pukul \d{2}\.\d{2}\.\d{2}|Dimuat pukul \d{2}:\d{2}:\d{2}/,
    );
    await userEvent.click(screen.getByTestId('dash-reload'));
    await waitFor(() => expect(callsTo(fetchMock, 'GET', '/api/v1/ddcls')).toHaveLength(2));
    await screen.findByTestId('row-a');
  });
});

describe('search, filters and sorting (AC5.2.1, AC5.2.2, BR5.3-BR5.6)', () => {
  it('sends the search 300 ms after the last keystroke, once', async () => {
    const fetchMock = await open('viewer', () => json(200, page([row({ id: 'a' })])));
    await screen.findByTestId('row-a');
    vi.useFakeTimers(); // only now: the first load ran on the real clock
    const calls = () => callsTo(fetchMock, 'GET', '/api/v1/ddcls').length;
    expect(calls()).toBe(1);
    const box = screen.getByTestId('dash-search');
    fireEvent.change(box, { target: { value: 'r' } });
    await act(async () => vi.advanceTimersByTimeAsync(200));
    fireEvent.change(box, { target: { value: 'ri' } });
    await act(async () => vi.advanceTimersByTimeAsync(299));
    expect(calls()).toBe(1); // still waiting
    await act(async () => vi.advanceTimersByTimeAsync(2));
    expect(calls()).toBe(2);
    expect(queryOf(fetchMock.mock.calls, 1)).toMatchObject({ search: 'ri' });
  });

  it('drops the answer of an older request when a newer one was sent', async () => {
    const gates: Array<(b: unknown) => void> = [];
    const fetchMock = await open('viewer', (_i, url) =>
      url?.searchParams.has('status')
        ? new Promise<Response>((resolve) => gates.push((b) => resolve(json(200, b))))
        : json(200, page([])),
    );
    await screen.findByTestId('dash-empty');
    await userEvent.selectOptions(screen.getByTestId('dash-status'), 'Draft'); // request A (slow)
    await userEvent.selectOptions(screen.getByTestId('dash-status'), 'Tereksekusi'); // request B (newer)
    await waitFor(() => expect(gates).toHaveLength(2));
    gates[1]!(page([row({ id: 'new', title: 'Hasil terbaru' })])); // B answers first
    expect(await screen.findByTestId('row-new')).toBeInTheDocument();
    gates[0]!(page([row({ id: 'old', title: 'Hasil lama' })])); // A answers late
    await act(async () => undefined);
    expect(screen.queryByTestId('row-old')).not.toBeInTheDocument();
    expect(screen.getByTestId('row-new')).toBeInTheDocument();
    expect(queryOf(fetchMock.mock.calls, 2)).toMatchObject({ status: 'Tereksekusi' });
  });

  it('sends status and dates (with the chosen date field) immediately and goes back to page 1', async () => {
    const fetchMock = await open('viewer', () =>
      json(
        200,
        page(
          Array.from({ length: 25 }, (_v, i) => row({ id: `r${i}` })),
          { total: 60 },
        ),
      ),
    );
    await screen.findByTestId('row-r0');
    await userEvent.click(screen.getByTestId('dash-next'));
    await waitFor(() => expect(queryOf(fetchMock.mock.calls, 1)).toMatchObject({ page: '2' }));
    await screen.findByTestId('row-r0');
    await userEvent.selectOptions(screen.getByTestId('dash-status'), 'SudahDikirim');
    await userEvent.selectOptions(screen.getByTestId('dash-datefield'), 'sent');
    fireEvent.change(screen.getByTestId('dash-from'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByTestId('dash-to'), { target: { value: '2026-11-30' } });
    await waitFor(() => {
      const n = callsTo(fetchMock, 'GET', '/api/v1/ddcls').length;
      expect(queryOf(fetchMock.mock.calls, n - 1)).toMatchObject({
        status: 'SudahDikirim',
        dateField: 'sent',
        dateFrom: '2026-11-01',
        dateTo: '2026-11-30',
      });
      expect(queryOf(fetchMock.mock.calls, n - 1)).not.toHaveProperty('page');
    });
  });

  it('sorts by a column heading, flips the direction on a second click and marks the column', async () => {
    const fetchMock = await open('viewer', () => json(200, page([row({ id: 'a' })])));
    await screen.findByTestId('row-a');
    const th = (id: string) => screen.getByTestId(id).closest('th')!;
    expect(th('sort-createdAt')).toHaveAttribute('aria-sort', 'descending');
    expect(th('sort-title')).toHaveAttribute('aria-sort', 'none');
    await userEvent.click(screen.getByTestId('sort-title'));
    await screen.findByTestId('row-a');
    expect(th('sort-title')).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getByTestId('sort-title')).toHaveTextContent('naik'); // text, not colour alone
    expect(th('sort-createdAt')).toHaveAttribute('aria-sort', 'none');
    await userEvent.click(screen.getByTestId('sort-title'));
    await screen.findByTestId('row-a');
    expect(th('sort-title')).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByTestId('sort-title')).toHaveTextContent('turun');
    await userEvent.click(screen.getByTestId('sort-sentAt'));
    await screen.findByTestId('row-a');
    const n = callsTo(fetchMock, 'GET', '/api/v1/ddcls').length;
    expect(queryOf(fetchMock.mock.calls, 1)).toMatchObject({ sortBy: 'title', order: 'asc' });
    expect(queryOf(fetchMock.mock.calls, 2)).toMatchObject({ sortBy: 'title', order: 'desc' });
    expect(queryOf(fetchMock.mock.calls, n - 1)).toMatchObject({ sortBy: 'sentAt', order: 'desc' });
  });
});

describe('paging (BR5.7)', () => {
  const full = (from: number, count: number, total: number, p: number) =>
    page(
      Array.from({ length: count }, (_v, i) => row({ id: `r${from + i}` })),
      { total, page: p },
    );

  it('shows "Menampilkan A–B dari N" and moves between pages, disabled at both ends', async () => {
    await open('viewer', (_i, url) => {
      const p = Number(url?.searchParams.get('page') ?? '1');
      return json(
        200,
        p === 1 ? full(1, 25, 60, 1) : p === 2 ? full(26, 25, 60, 2) : full(51, 10, 60, 3),
      );
    });
    await screen.findByTestId('row-r1');
    expect(screen.getByTestId('dash-range')).toHaveTextContent('Menampilkan 1–25 dari 60');
    expect(screen.getByTestId('dash-prev')).toBeDisabled();
    await userEvent.click(screen.getByTestId('dash-next'));
    await screen.findByTestId('row-r26');
    expect(screen.getByTestId('dash-range')).toHaveTextContent('Menampilkan 26–50 dari 60');
    await userEvent.click(screen.getByTestId('dash-next'));
    await screen.findByTestId('row-r51');
    expect(screen.getByTestId('dash-range')).toHaveTextContent('Menampilkan 51–60 dari 60');
    expect(screen.getByTestId('dash-next')).toBeDisabled();
    await userEvent.click(screen.getByTestId('dash-prev'));
    await screen.findByTestId('row-r26');
  });

  it('moves to the last page that exists when the requested page is past the end (rows were deleted meanwhile)', async () => {
    let shrunk = false;
    const fetchMock = await open('viewer', (_i, url) => {
      const p = Number(url?.searchParams.get('page') ?? '1');
      if (p === 3) {
        shrunk = true; // 60 rows became 30 while the person was on page 2
        return json(200, page([], { total: 30, page: 3 }));
      }
      if (p === 2) return json(200, shrunk ? full(26, 5, 30, 2) : full(26, 25, 60, 2));
      return json(200, full(1, 25, shrunk ? 30 : 60, 1));
    });
    await screen.findByTestId('row-r1');
    await userEvent.click(screen.getByTestId('dash-next'));
    await screen.findByTestId('row-r26');
    await userEvent.click(screen.getByTestId('dash-next')); // page 3 is gone: the answer is empty with total 30
    await waitFor(() =>
      expect(screen.getByTestId('dash-range')).toHaveTextContent('Menampilkan 26–30 dari 30'),
    );
    const n = callsTo(fetchMock, 'GET', '/api/v1/ddcls').length;
    expect(queryOf(fetchMock.mock.calls, n - 1)).toMatchObject({ page: '2' });
    expect(screen.queryByTestId('dash-empty')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dash-no-match')).not.toBeInTheDocument();
  });
});

describe('opening a DDCL (BR5.9, BR5.14)', () => {
  const family = () =>
    row({
      id: 'v3',
      familyId: 'v1',
      title: 'Rilis v3',
      versionNumber: 3,
      versions: [
        { id: 'v1', versionNumber: 1, title: 'Rilis', status: 'Sudah Dikirim' },
        { id: 'v2', versionNumber: 2, title: 'Rilis v2', status: 'Sudah Dikirim' },
        { id: 'v3', versionNumber: 3, title: 'Rilis v3', status: 'Draft' },
      ],
    });

  it('opens the newest version in Susun DDCL when the row is clicked, without taking the lock', async () => {
    const fetchMock = await open('viewer', () => json(200, page([family()])), {
      'GET /api/v1/ddcls/v3': () => json(200, ddclView({ id: 'v3', title: 'Rilis v3' })),
    });
    await userEvent.click(await screen.findByTestId('row-v1'));
    expect(await screen.findByTestId('screen-editor')).toBeInTheDocument();
    expect(screen.getByTestId('editor-title')).toHaveTextContent('Rilis v3');
    expect(screen.getByTestId('tab-compose')).toHaveAttribute('aria-current', 'page');
    expect(
      fetchMock.mock.calls.some(([, i]) => i?.method === 'POST' || i?.method === 'DELETE'),
    ).toBe(false);
  });

  it('opens the version picked in the version list, newest preselected, listed from v1', async () => {
    await open('viewer', () => json(200, page([family()])), {
      'GET /api/v1/ddcls/v1': () => json(200, ddclView({ id: 'v1', title: 'Rilis' })),
    });
    const select = (await screen.findByTestId('versions-v1')) as HTMLSelectElement;
    expect(select.value).toBe('v3');
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Versi 1 (Sudah Dikirim)', 'Versi 2 (Sudah Dikirim)', 'Versi 3 (Draft)']);
    await userEvent.selectOptions(select, 'v1');
    expect(await screen.findByTestId('screen-editor')).toBeInTheDocument();
    expect(screen.getByTestId('editor-title')).toHaveTextContent('Rilis');
  });

  it('can be reached and opened with the keyboard (Enter on the focused row), and the version list does not open the row', async () => {
    await open('viewer', () => json(200, page([family()])), {
      'GET /api/v1/ddcls/v3': () => json(200, ddclView({ id: 'v3', title: 'Rilis v3' })),
    });
    const tr = await screen.findByTestId('row-v1');
    expect(tr).toHaveAttribute('tabindex', '0');
    tr.focus();
    expect(tr).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId('versions-v1'), { key: 'Enter' });
    expect(screen.queryByTestId('screen-editor')).not.toBeInTheDocument();
    fireEvent.keyDown(tr, { key: 'Enter' });
    expect(await screen.findByTestId('screen-editor')).toBeInTheDocument();
  });

  it('answers 404 on open with a message on the Dashboard and reloads the list', async () => {
    const fetchMock = await open('viewer', () => json(200, page([row({ id: 'gone' })])), {
      'GET /api/v1/ddcls/gone': () =>
        json(404, { error: 'not_found', message: 'DDCL tidak ditemukan' }),
    });
    await userEvent.click(await screen.findByTestId('row-gone'));
    expect(await screen.findByTestId('dashboard-notice')).toHaveTextContent('DDCL tidak ditemukan');
    expect(screen.queryByTestId('screen-editor')).not.toBeInTheDocument();
    await waitFor(() => expect(callsTo(fetchMock, 'GET', '/api/v1/ddcls')).toHaveLength(2));
    expect(screen.getByTestId('screen-dashboard')).toBeInTheDocument();
  });
});

describe('kept while signed in, dropped at logout (BR5.12)', () => {
  it('keeps the filter and sort when the person visits another menu and comes back, and reloads the list', async () => {
    const fetchMock = await open('admin', () => json(200, page([row({ id: 'a' })])), {
      'GET /api/v1/steps': () => json(200, []),
    });
    await screen.findByTestId('row-a');
    await userEvent.selectOptions(screen.getByTestId('dash-status'), 'Draft');
    await userEvent.click(screen.getByTestId('sort-title'));
    await screen.findByTestId('row-a');
    await userEvent.click(screen.getByTestId('tab-library'));
    expect(screen.queryByTestId('screen-dashboard')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('tab-dashboard'));
    expect(screen.getByTestId('dash-status')).toHaveValue('Draft');
    await screen.findByTestId('row-a');
    const n = callsTo(fetchMock, 'GET', '/api/v1/ddcls').length;
    expect(queryOf(fetchMock.mock.calls, n - 1)).toMatchObject({
      status: 'Draft',
      sortBy: 'title',
      order: 'asc',
    });
  });

  it('starts from empty filters for the next person after a logout', async () => {
    let signedIn = true;
    mockFetch('admin', {
      [LIST]: () => json(200, page([row({ id: 'a' })])),
      'GET /api/v1/auth/me': () => (signedIn ? json(200, me('admin')) : json(401, {})),
      'POST /api/v1/auth/logout': () => {
        signedIn = false;
        return new Response(null, { status: 204 });
      },
      'POST /api/v1/auth/login': () => json(200, { sessionToken: 't', user: me('viewer') }),
    });
    render(<App />);
    const user = userEvent.setup();
    await screen.findByTestId('row-a');
    await user.selectOptions(screen.getByTestId('dash-status'), 'Tereksekusi');
    await user.click(screen.getByTestId('logout'));
    await screen.findByTestId('login-form');
    signedIn = true;
    await user.type(screen.getByTestId('login-email'), 'v@example.test');
    await user.type(screen.getByTestId('login-password'), 'kata-sandi-panjang');
    await user.click(screen.getByTestId('login-submit'));
    await screen.findByTestId('row-a');
    expect(screen.getByTestId('dash-status')).toHaveValue('');
  });

  it('goes to Login when the list answers 401 (session expired)', async () => {
    await open('viewer', () => json(401, { error: 'unauthorized' }));
    expect(await screen.findByTestId('login-form')).toBeInTheDocument();
  });
});
