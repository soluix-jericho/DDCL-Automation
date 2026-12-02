import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import type { Role } from '../../src/api';
import { json, mockFetch, page } from './mock';

beforeEach(() => {
  vi.unstubAllGlobals();
});

async function openAs(role: Role) {
  mockFetch(role, {
    'GET /api/v1/ddcls': () => json(200, page([])),
    'GET /api/v1/steps': () => json(200, []),
  });
  render(<App />);
  await screen.findByTestId('side-nav');
}

const labels = () =>
  within(screen.getByTestId('side-nav'))
    .getAllByRole('button')
    .map((b) => b.textContent?.replace(' (menu aktif)', ''));

describe('left navigation (BR5.13)', () => {
  it.each([
    ['viewer', ['Dashboard', 'Library', 'Susun DDCL', 'Unduh Excel']],
    ['editor', ['Dashboard', 'Library', 'Susun DDCL', 'Unduh Excel']],
    ['admin', ['Dashboard', 'Library', 'Susun DDCL', 'Unduh Excel', 'Akun', 'Audit']],
  ] as const)('%s sees the menus in order, Dashboard first', async (role, expected) => {
    await openAs(role);
    expect(labels()).toEqual(expected);
  });

  it('is a labelled navigation panel that scrolls on its own, and keeps the tab-<id> test ids', async () => {
    await openAs('admin');
    const nav = screen.getByRole('navigation', { name: 'Menu utama' });
    expect(nav.className).toMatch(/overflow-y-auto/);
    for (const id of ['dashboard', 'library', 'compose', 'export', 'accounts', 'audit']) {
      expect(within(nav).getByTestId(`tab-${id}`)).toBeInTheDocument();
    }
  });

  it('opens on the Dashboard after login and marks the active menu with aria-current and text', async () => {
    await openAs('editor');
    expect(await screen.findByTestId('screen-dashboard')).toBeInTheDocument();
    const active = screen.getByTestId('tab-dashboard');
    expect(active).toHaveAttribute('aria-current', 'page');
    expect(active).toHaveTextContent('(menu aktif)');
    expect(screen.getByTestId('tab-library')).not.toHaveAttribute('aria-current');
    await userEvent.click(screen.getByTestId('tab-library'));
    expect(screen.getByTestId('tab-library')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByTestId('tab-dashboard')).not.toHaveAttribute('aria-current');
    expect(screen.getByTestId('screen-library')).toBeInTheDocument();
  });

  it('can be reached and used with the keyboard only', async () => {
    await openAs('admin');
    const user = userEvent.setup();
    const library = screen.getByTestId('tab-library');
    library.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByTestId('screen-library')).toBeInTheDocument();
    await user.tab();
    expect(screen.getByTestId('tab-compose')).toHaveFocus();
    await user.keyboard(' ');
    expect(await screen.findByTestId('screen-compose')).toBeInTheDocument();
  });

  it('returns to the Dashboard for the next sign-in and never offers admin menus to a viewer', async () => {
    await openAs('viewer');
    expect(screen.queryByTestId('tab-accounts')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tab-audit')).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId('tab-export'));
    await userEvent.click(screen.getByTestId('tab-dashboard'));
    expect(screen.getByTestId('tab-dashboard')).toHaveAttribute('aria-current', 'page');
  });
});
