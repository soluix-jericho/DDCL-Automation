import { describe, expect, it } from 'vitest';
import { loadConfig, loadReportConfig } from '../../src/config';

describe('loadReportConfig (NFR3.42, NFR3.43)', () => {
  it('defaults to Asia/Jakarta, 5000 ms statements and 6000 ms transactions', () => {
    expect(loadReportConfig({})).toEqual({ timezone: 'Asia/Jakarta', statementTimeoutMs: 5000, txTimeoutMs: 6000 });
  });

  it('reads a valid zone and both limits', () => {
    expect(loadReportConfig({ REPORT_TIMEZONE: 'UTC', REPORT_STATEMENT_TIMEOUT_MS: '2000', REPORT_TX_TIMEOUT_MS: '3000' })).toEqual({
      timezone: 'UTC', statementTimeoutMs: 2000, txTimeoutMs: 3000,
    });
    expect(loadReportConfig({ REPORT_TIMEZONE: 'America/New_York' }).timezone).toBe('America/New_York');
  });

  it.each(['Mars/Olympus', 'WIB', '+07:00', 'Jakarta'])('refuses the zone %s, naming REPORT_TIMEZONE', (tz) => {
    expect(() => loadReportConfig({ REPORT_TIMEZONE: tz })).toThrow(/REPORT_TIMEZONE/);
  });

  it.each(['0', '-1', '2.5', 'abc'])('refuses the statement limit %s, naming its key', (v) => {
    expect(() => loadReportConfig({ REPORT_STATEMENT_TIMEOUT_MS: v })).toThrow(/REPORT_STATEMENT_TIMEOUT_MS/);
    expect(() => loadReportConfig({ REPORT_TX_TIMEOUT_MS: v })).toThrow(/REPORT_TX_TIMEOUT_MS/);
  });

  it('requires the transaction limit to be larger than the statement limit', () => {
    expect(() => loadReportConfig({ REPORT_STATEMENT_TIMEOUT_MS: '5000', REPORT_TX_TIMEOUT_MS: '5000' })).toThrow(/REPORT_TX_TIMEOUT_MS/);
    expect(() => loadReportConfig({ REPORT_STATEMENT_TIMEOUT_MS: '7000' })).toThrow(/REPORT_TX_TIMEOUT_MS/); // default 6000 is not larger
    expect(loadReportConfig({ REPORT_STATEMENT_TIMEOUT_MS: '5000', REPORT_TX_TIMEOUT_MS: '5001' }).txTimeoutMs).toBe(5001);
  });

  it('is part of loadConfig, so a bad value stops the start', () => {
    const base = { ALLOWED_ORIGINS: 'http://x.test' };
    expect(loadConfig(base).report.timezone).toBe('Asia/Jakarta');
    expect(() => loadConfig({ ...base, REPORT_TIMEZONE: 'Nope/Nope' })).toThrow(/REPORT_TIMEZONE/);
  });
});
