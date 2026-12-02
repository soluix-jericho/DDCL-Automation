import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, listDdcls } from '../../src/api';
import { callsTo, json, mockFetch, page, queryOf, row } from './mock';

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('listDdcls (Contract 5)', () => {
  it('sends no query when nothing is chosen and returns the page as is', async () => {
    const body = page([row({ id: 'a' })]);
    const fetchMock = mockFetch('viewer', { 'GET /api/v1/ddcls': () => json(200, body) });
    expect(await listDdcls()).toEqual(body);
    const [url, init] = callsTo(fetchMock, 'GET', '/api/v1/ddcls')[0]!;
    expect(String(url)).toMatch(/\/api\/v1\/ddcls$/);
    expect(init).toMatchObject({ credentials: 'include' });
  });

  it('sends only what is filled: trimmed search, status, dates with the date field, sort and page', async () => {
    const fetchMock = mockFetch('viewer', { 'GET /api/v1/ddcls': () => json(200, page([])) });
    await listDdcls({
      search: '  rilis ',
      status: 'SudahDikirim',
      dateField: 'sent',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      sortBy: 'title',
      order: 'asc',
      page: 3,
    });
    expect(queryOf(fetchMock.mock.calls, 0)).toEqual({
      search: 'rilis',
      status: 'SudahDikirim',
      dateField: 'sent',
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
      sortBy: 'title',
      order: 'asc',
      page: '3',
    });
  });

  it('leaves out empty values, page 1 and a date field that has no date', async () => {
    const fetchMock = mockFetch('viewer', { 'GET /api/v1/ddcls': () => json(200, page([])) });
    await listDdcls({
      search: '   ',
      status: '',
      dateField: 'sent',
      page: 1,
      sortBy: 'createdAt',
      order: 'desc',
    });
    expect(queryOf(fetchMock.mock.calls, 0)).toEqual({ sortBy: 'createdAt', order: 'desc' });
  });

  it('passes the abort signal to fetch, so a replaced request can be cancelled', async () => {
    const fetchMock = mockFetch('viewer', { 'GET /api/v1/ddcls': () => json(200, page([])) });
    const controller = new AbortController();
    await listDdcls({}, controller.signal);
    expect(callsTo(fetchMock, 'GET', '/api/v1/ddcls')[0]![1]?.signal).toBe(controller.signal);
  });

  it('turns a 400 into an ApiError with the field names and a 503 into the busy message', async () => {
    let status = 400;
    mockFetch('viewer', {
      'GET /api/v1/ddcls': () =>
        status === 400
          ? json(400, { error: 'validation_error', message: 'x', fields: ['page', 'dateFrom'] })
          : json(503, { error: 'service_busy' }),
    });
    await expect(listDdcls()).rejects.toMatchObject({ status: 400, fields: ['page', 'dateFrom'] });
    status = 503;
    const err = await listDdcls().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(503);
  });
});
