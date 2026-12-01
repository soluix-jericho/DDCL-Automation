import type { PrismaClient } from '@prisma/client';
import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { minRoleFor, ROUTE_ROLES } from '../../src/roles';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { makeU3App } from './helpers';

let prisma: PrismaClient;
let app: AuthApp;
const routes: string[] = [];
beforeAll(() => {
  prisma = createTestPrisma();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncateAll(prisma);
  routes.length = 0;
  ({ app } = await makeU3App(prisma, { onRoute: (r) => routes.push(`${[r.method].flat().join('|')} ${r.url}`) }));
  await app.ready();
});
afterEach(async () => {
  await app.close();
});

const U3: Array<[string, string, 'viewer' | 'editor' | 'admin']> = [
  ['GET', '/ddcls/:id', 'viewer'],
  ['POST', '/ddcls', 'editor'],
  ['PATCH', '/ddcls/:id', 'editor'],
  ['DELETE', '/ddcls/:id', 'admin'],
  ['POST', '/ddcls/:id/lock', 'editor'],
  ['DELETE', '/ddcls/:id/lock', 'editor'],
  ['POST', '/ddcls/:id/checklist-items', 'editor'],
  ['PATCH', '/ddcls/:id/checklist-items/:itemId', 'editor'],
  ['DELETE', '/ddcls/:id/checklist-items/:itemId', 'editor'],
  ['POST', '/ddcls/:id/checklist-items/:itemId/duplicate', 'editor'],
  ['POST', '/ddcls/:id/bundle-items', 'editor'],
  ['PATCH', '/ddcls/:id/rollback-items/:rid', 'editor'],
  ['DELETE', '/ddcls/:id/rollback-items/:rid', 'editor'],
  ['POST', '/ddcls/:id/submit', 'editor'],
  ['POST', '/ddcls/:id/execute', 'editor'],
  ['POST', '/ddcls/:id/rollback', 'editor'],
  ['PATCH', '/ddcls/:id/dates', 'editor'],
  ['POST', '/ddcls/:id/versions', 'editor'],
];

describe('U3 route role map (BR3.17, NFR5.20)', () => {
  it.each(U3)('%s %s needs %s', (method, url, role) => {
    expect(minRoleFor(method, url)).toBe(role);
  });

  it('every registered /ddcls route has an explicit role declaration', () => {
    const ddcl = routes.filter((r) => r.includes('/api/v1/ddcls') && !r.startsWith('HEAD'));
    expect(ddcl.length).toBeGreaterThanOrEqual(U3.length);
    for (const r of ddcl) {
      const [method, url] = r.split(' ') as [string, string];
      const key = `${method.split('|')[0]} ${url.replace('/api/v1', '')}`;
      expect(ROUTE_ROLES, key).toHaveProperty([key]);
    }
  });

  it('the declared U3 routes are exactly the registered ones (no declared-but-missing route)', () => {
    for (const [m, u] of U3) expect(routes.some((r) => r.split(' ')[0]!.split('|').includes(m) && r.endsWith(` /api/v1${u}`)), `${m} ${u}`).toBe(true);
  });
});
