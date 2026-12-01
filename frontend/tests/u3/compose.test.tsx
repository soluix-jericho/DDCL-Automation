import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ComposeScreen } from '../../src/screens/ComposeScreen';
import { bodyOf, callsTo, ddclView, json, mockFetch } from './mock';

beforeEach(() => {
  vi.unstubAllGlobals();
});

async function fill(values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) {
    fireEvent.change(screen.getByTestId(`header-${key}-input`), { target: { value } });
  }
}

describe('Buat DDCL (AC2.1.1, AC2.1.2)', () => {
  it('shows every field the server names at once and keeps what the person typed', async () => {
    mockFetch('editor', {
      'POST /api/v1/ddcls': () =>
        json(400, { error: 'validation_error', message: 'Field belum valid', fields: ['startDate', 'impactedSystem', 'environment'] }),
    });
    render(<ComposeScreen onDdclCreated={() => undefined} />);
    await userEvent.type(screen.getByTestId('ddcl-title-input'), 'Rilis November');
    await fill({ date: '2026-10-26', phaseRelease: 'P1', releaseObjective: 'Uji' });
    await userEvent.click(screen.getByTestId('ddcl-submit'));
    for (const f of ['startDate', 'impactedSystem', 'environment']) {
      expect(await screen.findByTestId(`compose-field-error-${f}`)).toBeInTheDocument();
    }
    expect(screen.queryByTestId('compose-field-error-date')).not.toBeInTheDocument();
    expect(screen.getByTestId('compose-error')).toHaveTextContent('Field belum valid');
    expect(screen.getByTestId('ddcl-title-input')).toHaveValue('Rilis November');
    expect(screen.getByTestId('header-date-input')).toHaveValue('2026-10-26');
    expect(screen.getByTestId('header-phaseRelease-input')).toHaveValue('P1');
  });

  it('marks Technical Changes as optional and sends the created DDCL to the caller', async () => {
    const fetchMock = mockFetch('editor', { 'POST /api/v1/ddcls': () => json(201, ddclView({ id: 'd9' })) });
    const onCreated = vi.fn();
    render(<ComposeScreen onDdclCreated={onCreated} />);
    expect(screen.getByText(/Technical changes \(opsional\)/)).toBeInTheDocument();
    await userEvent.type(screen.getByTestId('ddcl-title-input'), 'T');
    await fill({ date: '2026-10-26', startDate: '2026-10-26', impactedSystem: 'CES', environment: 'PROD', phaseRelease: 'P1', releaseObjective: 'Uji' });
    await userEvent.click(screen.getByTestId('ddcl-submit'));
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'd9' })));
    expect(bodyOf(callsTo(fetchMock, 'POST', '/api/v1/ddcls')[0])).toMatchObject({ title: 'T' });
  });

  it('a viewer sees the read-only notice and no form', () => {
    mockFetch('viewer');
    render(<ComposeScreen onDdclCreated={() => undefined} canWrite={false} />);
    expect(screen.getByTestId('compose-readonly')).toBeInTheDocument();
    expect(screen.queryByTestId('ddcl-submit')).not.toBeInTheDocument();
  });
});
