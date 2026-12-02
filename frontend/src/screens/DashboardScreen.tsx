import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  DdclFamilyRow,
  DdclListPage,
  DdclListParams,
  DdclStatus,
  DdclStatusFilter,
  listDdcls,
} from '../api';

/** What the person has chosen on the Dashboard. It lives in the shell so it survives moving to another menu (BR5.12). */
export interface DashboardState {
  search: string;
  status: DdclStatusFilter | '';
  dateField: 'created' | 'sent';
  dateFrom: string;
  dateTo: string;
  sortBy: 'createdAt' | 'title' | 'sentAt' | 'status';
  order: 'asc' | 'desc';
  page: number;
}

export const INITIAL_DASHBOARD: DashboardState = {
  search: '',
  status: '',
  dateField: 'created',
  dateFrom: '',
  dateTo: '',
  sortBy: 'createdAt',
  order: 'desc',
  page: 1,
};

const PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 300;
const STATUS_OPTIONS: Array<{ value: DdclStatusFilter; label: DdclStatus }> = [
  { value: 'Draft', label: 'Draft' },
  { value: 'SudahDikirim', label: 'Sudah Dikirim' },
  { value: 'Tereksekusi', label: 'Tereksekusi' },
  { value: 'DiRollback', label: 'Di-rollback' },
];
const DEFAULT_ORDER = { createdAt: 'desc', sentAt: 'desc', title: 'asc', status: 'asc' } as const;

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' });
const timeFormat = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

/** The server's calendar day is its REPORT_TIMEZONE (Asia/Jakarta by default); the table shows days in that zone. */
function day(iso: string | null): string {
  return iso ? dayFormat.format(new Date(iso)) : '—';
}

function hasFilter(s: DashboardState): boolean {
  return s.search.trim() !== '' || s.status !== '' || s.dateFrom !== '' || s.dateTo !== '';
}

/** "3 step: A, B, C +2 lainnya" (BR5.8). Names are text, never markup; long ones are cut by CSS with the full text in title. */
function StepSummary({ row }: { row: DdclFamilyRow }) {
  if (row.stepCount === 0) return <span>Belum ada step</span>;
  const more = row.stepCount - row.stepNames.length;
  return (
    <span>
      {row.stepCount} step:{' '}
      {row.stepNames.map((n, i) => (
        <span key={i}>
          {i > 0 && ', '}
          <span title={n} className="inline-block max-w-[12rem] truncate align-bottom">
            {n}
          </span>
        </span>
      ))}
      {more > 0 && ` +${more} lainnya`}
    </span>
  );
}

interface Props {
  state: DashboardState;
  onStateChange: (s: DashboardState) => void;
  canCreate: boolean;
  /** Opens a DDCL (by id) in the compose menu; the Dashboard never takes the lock (BR5.9). */
  onOpen: (id: string) => void;
  onCreate: () => void;
  /** A message from the shell, e.g. the DDCL that was opened has been deleted (BR5.14). */
  notice?: string | null;
  /** The shell bumps this to make the list reload (e.g. after the 404 above). */
  reloadKey?: number;
}

/** U5 Dashboard: the list of DDCLs with search, filters, sorting and paging (US5.1, US5.2). */
export function DashboardScreen({
  state,
  onStateChange,
  canCreate,
  onOpen,
  onCreate,
  notice,
  reloadKey = 0,
}: Props) {
  const [data, setData] = useState<DdclListPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<Date | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [searchText, setSearchText] = useState(state.search);

  // The latest state for the debounce timer, which must not capture an old one.
  const stateRef = useRef(state);
  stateRef.current = state;
  const change = useCallback(
    (patch: Partial<DashboardState>) => onStateChange({ ...stateRef.current, ...patch, page: 1 }),
    [onStateChange],
  );

  // Typing is sent 300 ms after the last keystroke (NFR1.43).
  useEffect(() => {
    if (searchText === stateRef.current.search) return;
    const timer = setTimeout(() => change({ search: searchText }), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchText, change]);

  // "Hapus semua filter" and similar changes of the search from outside the box.
  useEffect(() => {
    setSearchText(state.search);
  }, [state.search]);

  const { search, status, dateField, dateFrom, dateTo, sortBy, order, page } = state;
  useEffect(() => {
    const controller = new AbortController();
    const params: DdclListParams = {
      search,
      status,
      dateField,
      dateFrom,
      dateTo,
      sortBy,
      order,
      page,
    };
    setLoading(true);
    listDdcls(params, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return; // a newer request replaced this one: its answer is dropped
        setLoadError(null);
        setFilterError(null);
        // A page past the end (rows were deleted since): go to the last page that exists (BR5.7).
        if (result.items.length === 0 && result.total > 0 && page > 1) {
          onStateChange({ ...stateRef.current, page: Math.ceil(result.total / PAGE_SIZE) });
          return;
        }
        setData(result);
        setLoadedAt(new Date());
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoading(false);
        if (err instanceof ApiError && err.status === 400) {
          // The server refused a value: say which one, keep what was typed and what was shown (BR5.15).
          setLoadError(null);
          setFilterError(`Filter belum valid: ${err.fields.join(', ') || 'periksa isian'}.`);
          return;
        }
        setLoadError('Gagal memuat rekap DDCL. Periksa koneksi lalu coba lagi.');
      });
    return () => controller.abort();
  }, [
    search,
    status,
    dateField,
    dateFrom,
    dateTo,
    sortBy,
    order,
    page,
    reloadToken,
    reloadKey,
    onStateChange,
  ]);

  const reload = () => setReloadToken((n) => n + 1);

  function sortOn(column: DashboardState['sortBy']) {
    if (state.sortBy === column) change({ order: state.order === 'asc' ? 'desc' : 'asc' });
    else change({ sortBy: column, order: DEFAULT_ORDER[column] });
  }

  function clearFilters() {
    onStateChange({
      ...state,
      search: '',
      status: '',
      dateField: 'created',
      dateFrom: '',
      dateTo: '',
      page: 1,
    });
  }

  const header = (column: DashboardState['sortBy'], label: string) => {
    const active = state.sortBy === column;
    return (
      <th
        scope="col"
        aria-sort={active ? (state.order === 'asc' ? 'ascending' : 'descending') : 'none'}
        className="px-2 py-1 text-left"
      >
        <button
          type="button"
          data-testid={`sort-${column}`}
          className="font-semibold underline-offset-2 hover:underline"
          onClick={() => sortOn(column)}
        >
          {label}
          {active && <span> {state.order === 'asc' ? '▲ naik' : '▼ turun'}</span>}
        </button>
      </th>
    );
  };

  const input = 'rounded border border-gray-300 px-2 py-1';
  const total = data?.total ?? 0;
  const from = data && data.items.length > 0 ? (data.page - 1) * PAGE_SIZE + 1 : 0;
  const to = data && data.items.length > 0 ? from + data.items.length - 1 : 0;
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <section data-testid="screen-dashboard" className="space-y-4 p-2">
      <h2 className="text-lg font-semibold">Dashboard</h2>
      {notice && (
        <p
          role="alert"
          data-testid="dashboard-notice"
          className="rounded border border-amber-400 bg-amber-50 px-3 py-2"
        >
          {notice}
        </p>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="dash-search" className="block text-sm font-medium">
            Cari judul
          </label>
          <input
            id="dash-search"
            data-testid="dash-search"
            type="search"
            className={input}
            value={searchText}
            maxLength={200}
            onChange={(e) => setSearchText(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="dash-status" className="block text-sm font-medium">
            Status
          </label>
          <select
            id="dash-status"
            data-testid="dash-status"
            className={input}
            value={state.status}
            onChange={(e) => change({ status: e.target.value as DdclStatusFilter | '' })}
          >
            <option value="">Semua status</option>
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="dash-datefield" className="block text-sm font-medium">
            Filter tanggal
          </label>
          <select
            id="dash-datefield"
            data-testid="dash-datefield"
            className={input}
            value={state.dateField}
            onChange={(e) => change({ dateField: e.target.value as 'created' | 'sent' })}
          >
            <option value="created">Tanggal dibuat</option>
            <option value="sent">Tanggal dikirim</option>
          </select>
        </div>
        <div>
          <label htmlFor="dash-from" className="block text-sm font-medium">
            Dari tanggal
          </label>
          <input
            id="dash-from"
            data-testid="dash-from"
            type="date"
            className={input}
            value={state.dateFrom}
            onChange={(e) => change({ dateFrom: e.target.value })}
          />
        </div>
        <div>
          <label htmlFor="dash-to" className="block text-sm font-medium">
            Sampai tanggal
          </label>
          <input
            id="dash-to"
            data-testid="dash-to"
            type="date"
            className={input}
            value={state.dateTo}
            onChange={(e) => change({ dateTo: e.target.value })}
          />
        </div>
        <button
          type="button"
          data-testid="dash-reload"
          className="rounded border border-gray-400 px-3 py-1"
          onClick={reload}
        >
          Muat ulang
        </button>
        {loadedAt && (
          <span data-testid="dash-loaded-at" className="text-sm text-gray-600">
            Dimuat pukul {timeFormat.format(loadedAt)}
          </span>
        )}
      </div>

      {filterError && (
        <p role="alert" data-testid="dash-filter-error" className="text-red-700">
          {filterError}
        </p>
      )}

      {loading && (
        <p role="status" data-testid="dash-loading">
          Memuat...
        </p>
      )}

      {!loading && loadError && (
        <div role="alert" data-testid="dash-error" className="space-y-2">
          <p>{loadError}</p>
          <button
            type="button"
            data-testid="dash-retry"
            className="rounded bg-blue-700 px-3 py-1 text-white"
            onClick={reload}
          >
            Coba lagi
          </button>
        </div>
      )}

      {!loading && !loadError && data && data.total === 0 && !hasFilter(state) && (
        <div data-testid="dash-empty" className="space-y-2">
          <p>Belum ada DDCL.</p>
          {canCreate && (
            <button
              type="button"
              data-testid="dash-create-first"
              className="rounded bg-blue-700 px-3 py-1 text-white"
              onClick={onCreate}
            >
              Buat DDCL pertama
            </button>
          )}
        </div>
      )}

      {!loading && !loadError && data && data.total === 0 && hasFilter(state) && (
        <div data-testid="dash-no-match" className="space-y-2">
          <p>Tidak ada DDCL yang cocok dengan filter.</p>
          <button
            type="button"
            data-testid="dash-clear-filters"
            className="rounded border border-gray-400 px-3 py-1"
            onClick={clearFilters}
          >
            Hapus semua filter
          </button>
        </div>
      )}

      {!loading && !loadError && data && data.items.length > 0 && (
        <>
          <div className="overflow-x-auto">
            <table data-testid="dash-table" className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b">
                  {header('title', 'Judul')}
                  <th scope="col" className="px-2 py-1 text-left">
                    Pembuat
                  </th>
                  {header('createdAt', 'Tanggal dibuat')}
                  {header('sentAt', 'Tanggal dikirim')}
                  {header('status', 'Status')}
                  <th scope="col" className="px-2 py-1 text-left">
                    Step
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr
                    key={row.familyId}
                    data-testid={`row-${row.familyId}`}
                    tabIndex={0}
                    className="cursor-pointer border-b hover:bg-gray-50 focus:bg-gray-100"
                    onClick={() => onOpen(row.id)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        onOpen(row.id);
                      }
                    }}
                  >
                    <td className="px-2 py-1">
                      <span
                        data-testid={`title-${row.familyId}`}
                        title={row.title}
                        className="inline-block max-w-[18rem] truncate align-bottom font-medium"
                      >
                        {row.title}
                      </span>
                      {row.versions.length > 1 && (
                        <select
                          data-testid={`versions-${row.familyId}`}
                          aria-label={`Pilih versi ${row.title}`}
                          className="ml-2 rounded border border-gray-300 px-1"
                          value={row.id}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                          onChange={(e) => onOpen(e.target.value)}
                        >
                          {row.versions.map((v) => (
                            <option key={v.id} value={v.id}>
                              {`Versi ${v.versionNumber} (${v.status})`}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="px-2 py-1">{row.createdByName}</td>
                    <td className="px-2 py-1">{day(row.createdAt)}</td>
                    <td className="px-2 py-1">{day(row.sentAt)}</td>
                    <td className="px-2 py-1">{row.status}</td>
                    <td className="px-2 py-1">
                      <StepSummary row={row} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span data-testid="dash-range">{`Menampilkan ${from}–${to} dari ${total}`}</span>
            <button
              type="button"
              data-testid="dash-prev"
              className="rounded border border-gray-400 px-3 py-1 disabled:opacity-50"
              disabled={state.page <= 1}
              onClick={() => onStateChange({ ...state, page: state.page - 1 })}
            >
              Sebelumnya
            </button>
            <button
              type="button"
              data-testid="dash-next"
              className="rounded border border-gray-400 px-3 py-1 disabled:opacity-50"
              disabled={state.page >= lastPage}
              onClick={() => onStateChange({ ...state, page: state.page + 1 })}
            >
              Berikutnya
            </button>
          </div>
        </>
      )}
    </section>
  );
}
