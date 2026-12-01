import { describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config';

const base = { ALLOWED_ORIGINS: 'http://x.test' };

describe('loadConfig: edit lock (BR3.9, NFR3.34)', () => {
  it('defaults to 15 minutes lifetime and a 5 minute renewal', () => {
    expect(loadConfig({ ...base }).lock).toEqual({ ttlMinutes: 15, renewMinutes: 5 });
  });

  it('reads both values from the environment', () => {
    expect(loadConfig({ ...base, LOCK_TTL_MINUTES: '30', LOCK_RENEW_MINUTES: '10' }).lock).toEqual({ ttlMinutes: 30, renewMinutes: 10 });
  });

  it.each(['0', '-5', '2.5', 'abc'])('fails naming LOCK_TTL_MINUTES for %s', (v) => {
    expect(() => loadConfig({ ...base, LOCK_TTL_MINUTES: v })).toThrow(/LOCK_TTL_MINUTES/);
  });

  it('fails naming LOCK_RENEW_MINUTES for an invalid value or one that is not below half of the lifetime', () => {
    expect(() => loadConfig({ ...base, LOCK_RENEW_MINUTES: '0' })).toThrow(/LOCK_RENEW_MINUTES/);
    expect(() => loadConfig({ ...base, LOCK_RENEW_MINUTES: '8' })).toThrow(/LOCK_RENEW_MINUTES/); // 8*2 >= 15
    expect(() => loadConfig({ ...base, LOCK_TTL_MINUTES: '10', LOCK_RENEW_MINUTES: '5' })).toThrow(/LOCK_RENEW_MINUTES/);
    expect(loadConfig({ ...base, LOCK_TTL_MINUTES: '10', LOCK_RENEW_MINUTES: '4' }).lock.renewMinutes).toBe(4);
  });
});
