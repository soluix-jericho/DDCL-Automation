import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The script lives at the repository root; the backend image copies only backend/, so the file is absent there and
// these tests are skipped (CI and a normal checkout have it).
const SCRIPT = path.resolve(__dirname, '../../../scripts/log-summary.sh');
const present = existsSync(SCRIPT);

const line = (o: Record<string, unknown>) => JSON.stringify({ level: 'info', timestamp: '2026-12-02T01:00:00.000Z', ...o });
const list = (durationMs: number, extra: Record<string, unknown> = {}) =>
  line({ event: 'ddcl.list', durationMs, rows: 3, total: 3, status: 200, hasSearch: false, hasStatus: false, hasDate: false, sortBy: 'createdAt', page: 1, ...extra });

function run(lines: string[]) {
  const res = spawnSync('sh', [SCRIPT, '--stdin'], { input: lines.join('\n') + '\n', encoding: 'utf8' });
  const value = (label: string) => res.stdout.split('\n').find((l) => l.startsWith(label))?.split(':')[1]?.trim();
  return { code: res.status, out: res.stdout, value };
}

describe.skipIf(!present)('scripts/log-summary.sh (NFR3.44-NFR3.47)', () => {
  it('counts the list lines by level, the busy and lock-conflict events, the error lines and the p95', () => {
    const lines = [
      ...Array.from({ length: 19 }, (_, i) => list(10 + i)), // 10..28
      list(2500, { level: 'warn' }),
      line({ event: 'lock_conflict', level: 'warn' }),
      line({ event: 'status_changed', level: 'info' }),
      'plain text that is not a json log line',
    ];
    const r = run(lines);
    expect(r.code).toBe(0);
    expect(r.value('ddcl.list total')).toBe('20');
    expect(r.value('ddcl.list lambat')).toBe('1');
    expect(r.value('ddcl.list gagal')).toBe('0');
    expect(r.value('write_busy')).toBe('0');
    expect(r.value('lock_conflict')).toBe('1');
    expect(r.value('baris tingkat error')).toBe('0');
    expect(r.value('p95 durationMs')).toBe('28'); // 19th of 20 sorted values
  });

  it('exits 1 when a list failed, and counts every error line', () => {
    const r = run([list(12), list(30, { level: 'error', status: 503, errorClass: 'report-timeout' }), line({ level: 'error', operation: 'unhandled' })]);
    expect(r.code).toBe(1);
    expect(r.value('ddcl.list gagal')).toBe('1');
    expect(r.value('baris tingkat error')).toBe('2');
  });

  it('exits 1 on a write_busy event', () => {
    const r = run([list(5), line({ event: 'write_busy', level: 'warn', reason: 'write-limit' })]);
    expect(r.code).toBe(1);
    expect(r.value('write_busy')).toBe('1');
  });

  it('copes with docker compose name prefixes and with an empty log', () => {
    const prefixed = run([`backend-1  | ${list(40)}`, `backend-1  | ${list(60)}`]);
    expect(prefixed.value('ddcl.list total')).toBe('2');
    expect(prefixed.value('p95 durationMs')).toBe('60');
    const empty = run(['']);
    expect(empty.code).toBe(0);
    expect(empty.value('ddcl.list total')).toBe('0');
    expect(empty.value('p95 durationMs')).toBe('-');
  });

  it('is accepted by shellcheck when it is installed', () => {
    const which = spawnSync('shellcheck', ['--version'], { encoding: 'utf8' });
    if (which.error) return; // shellcheck is not installed here; CI runners have it
    const res = spawnSync('shellcheck', [SCRIPT], { encoding: 'utf8' });
    expect(res.stdout + res.stderr).toBe('');
    expect(res.status).toBe(0);
  });
});
