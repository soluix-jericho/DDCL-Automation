import type { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { minRoleFor, ROUTE_ROLES } from '../../src/roles';
import { createTestPrisma, truncateAll } from '../helpers/db';
import type { AuthApp } from '../u4/helpers';
import { getList, makeU5App } from './helpers';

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
  ({ app } = await makeU5App(prisma, { onRoute: (r) => routes.push(`${[r.method].flat().join('|')} ${r.url}`) }));
  await app.ready();
});
afterEach(async () => {
  await app.close();
});

describe('U5 route role map (BR5.11, NFR2.60)', () => {
  it('registers GET /ddcls for viewer', () => {
    expect(ROUTE_ROLES['GET /ddcls']).toBe('viewer');
    expect(minRoleFor('GET', '/ddcls')).toBe('viewer');
  });

  it('keeps the creation route editor-only next to it', () => {
    expect(minRoleFor('POST', '/ddcls')).toBe('editor');
  });

  it('leaves no registered route without a role declaration, the new one included', () => {
    expect(routes.some((r) => r.split(' ')[0]!.split('|').includes('GET') && r.endsWith(' /api/v1/ddcls'))).toBe(true);
    const keys = routes
      .filter((r) => r.includes('/api/v1/') && !r.startsWith('HEAD') && r !== 'POST /api/v1/auth/login')
      .map((r) => {
        const [methods, url] = r.split(' ') as [string, string];
        return `${methods.split('|')[0]} ${url.replace('/api/v1', '')}`;
      });
    expect(keys).toContain('GET /ddcls');
    expect(keys.filter((key) => !(key in ROUTE_ROLES))).toEqual([]);
  });

  it('would turn viewer and editor away if the entry were forgotten, since an unlisted route needs admin', async () => {
    const saved = ROUTE_ROLES['GET /ddcls'];
    delete ROUTE_ROLES['GET /ddcls'];
    try {
      expect((await getList(app, '', 'viewer')).statusCode).toBe(403);
      expect((await getList(app, '', 'editor')).statusCode).toBe(403);
      expect((await getList(app, '', 'admin')).statusCode).toBe(200);
    } finally {
      ROUTE_ROLES['GET /ddcls'] = saved as 'viewer';
    }
  });
});
