import { describe, expect, it } from 'vitest';
import { logDdclEvent } from '../../src/ddclEventLog';

function sink() {
  const lines: Array<{ level: string; obj: Record<string, unknown> }> = [];
  return {
    lines,
    info: (obj: Record<string, unknown>) => lines.push({ level: 'info', obj }),
    warn: (obj: Record<string, unknown>) => lines.push({ level: 'warn', obj }),
  };
}

describe('DdclEventLog (NFR3.40, NFR2.43)', () => {
  it('writes only whitelisted fields, even when the caller passes more', () => {
    const s = sink();
    logDdclEvent(s, {
      event: 'status_changed',
      ddclId: 'd1',
      userId: 'u1',
      fromStatus: 'Draft',
      toStatus: 'Sudah Dikirim',
      releaseObjective: 'RAHASIA',
      parameterValues: { a: 'b' },
    } as never);
    expect(s.lines).toHaveLength(1);
    expect(Object.keys(s.lines[0]!.obj).sort()).toEqual(['ddclId', 'event', 'fromStatus', 'toStatus', 'userId']);
    expect(JSON.stringify(s.lines)).not.toMatch(/RAHASIA/);
  });

  it('logs conflicts and rejections at warn level and the rest at info', () => {
    const s = sink();
    for (const event of ['lock_conflict', 'newer_version_exists', 'readonly_write_rejected', 'write_busy'] as const) logDdclEvent(s, { event });
    for (const event of ['status_changed', 'version_created', 'ddcl_deleted', 'lock_acquired', 'lock_released'] as const) logDdclEvent(s, { event });
    expect(s.lines.map((l) => l.level)).toEqual(['warn', 'warn', 'warn', 'warn', 'info', 'info', 'info', 'info', 'info']);
  });

  it('dates_changed carries field names only', () => {
    const s = sink();
    logDdclEvent(s, { event: 'dates_changed', ddclId: 'd', fields: ['sentAt'] });
    expect(s.lines[0]!.obj.fields).toEqual(['sentAt']);
  });
});
