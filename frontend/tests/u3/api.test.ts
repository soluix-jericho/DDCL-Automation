import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createVersion, getDdcl, lockDdcl, patchChecklistItem, patchHeader, submitDdcl } from '../../src/api';
import { bodyOf, callsTo, ddclView, json, mockFetch } from './mock';

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('U3 API client', () => {
  it('reads a DDCL and sends credentials', async () => {
    const fetchMock = mockFetch('editor', { 'GET /api/v1/ddcls/d1': () => json(200, ddclView()) });
    expect((await getDdcl('d1')).title).toBe('DDCL Uji');
    expect(fetchMock.mock.calls.find(([u]) => String(u).endsWith('/ddcls/d1'))?.[1]).toMatchObject({ credentials: 'include' });
  });

  it('carries the 409 code and the extra fields of the body', async () => {
    mockFetch('editor', {
      'POST /api/v1/ddcls/d1/lock': () => json(409, { error: 'locked_by_other', message: 'Sedang diedit', lockedBy: 'Budi' }),
      'POST /api/v1/ddcls/d1/versions': () => json(409, { error: 'newer_version_exists', message: 'x', latestId: 'd2' }),
    });
    const lockErr = (await lockDdcl('d1').catch((e) => e)) as ApiError;
    expect(lockErr).toMatchObject({ status: 409, code: 'locked_by_other', message: 'Sedang diedit' });
    expect(lockErr.data?.lockedBy).toBe('Budi');
    expect(((await createVersion('d1').catch((e) => e)) as ApiError).data?.latestId).toBe('d2');
  });

  it('keeps the read-only reason of a 403 but the generic text for other 403s', async () => {
    mockFetch('editor', {
      'PATCH /api/v1/ddcls/d1': () => json(403, { error: 'read_only', message: 'DDCL sudah dikirim dan tidak bisa diedit langsung.' }),
      'POST /api/v1/ddcls/d1/submit': () => json(403, { error: 'forbidden', message: 'apa pun' }),
    });
    expect(((await patchHeader('d1', { title: 'x' }).catch((e) => e)) as ApiError).message).toMatch(/tidak bisa diedit langsung/);
    expect(((await submitDdcl('d1').catch((e) => e)) as ApiError).message).toBe('Hak akses tidak cukup untuk aksi ini.');
  });

  it('never retries a write, 503 included', async () => {
    const fetchMock = mockFetch('editor', { 'PATCH /api/v1/ddcls/d1/checklist-items/c1': () => json(503, { error: 'service_busy', message: 'x' }) });
    const err = (await patchChecklistItem('d1', 'c1', { order: 2 }).catch((e) => e)) as ApiError;
    expect(err.status).toBe(503);
    expect(callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1/checklist-items/c1')).toHaveLength(1);
    expect(bodyOf(callsTo(fetchMock, 'PATCH', '/api/v1/ddcls/d1/checklist-items/c1')[0])).toEqual({ order: 2 });
  });
});
