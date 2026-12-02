import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { BuildAppOptions } from '../../src/app';
import type { ReportConfig } from '../../src/config';
import { createRepository, Repository } from '../../src/repository';
import { authApp, AuthApp, cheapPasswords, testConfig } from '../u4/helpers';

export type StatusName = 'Draft' | 'SudahDikirim' | 'Tereksekusi' | 'DiRollback';

export interface VersionSeed {
  status?: StatusName;
  /** ISO instant (UTC); default 2026-11-01T03:00:00Z. */
  createdAt?: string;
  /** ISO instant; for a non-Draft status it defaults to one day after createdAt. */
  sentAt?: string | null;
  title?: string;
  /** Names of the checklist rows, in order; each is written as the row's stepSnapshot name. */
  steps?: string[];
  creatorId?: string | null;
}

export interface FamilySeed {
  /** Fixed id of version 1 (also the familyId); random when absent. Useful where the tie-break by familyId is tested. */
  familyId?: string;
  /** Title of version 1; later versions get "<title> vN" unless they set their own. */
  title?: string;
  versions?: VersionSeed[];
}

const DAY = 86_400_000;

/**
 * Inserts one version family straight through Prisma and returns the ids in version order.
 * (The API creates versions one at a time under a lock; seeding directly keeps list tests fast and exact.)
 */
export async function seedFamily(prisma: PrismaClient, seed: FamilySeed = {}): Promise<string[]> {
  const versions = seed.versions ?? [{}];
  const base = seed.title ?? 'DDCL';
  const familyId = seed.familyId ?? randomUUID();
  const ids: string[] = [];
  for (const [i, v] of versions.entries()) {
    const id = i === 0 ? familyId : randomUUID();
    const status = v.status ?? 'Draft';
    const createdAt = new Date(v.createdAt ?? '2026-11-01T03:00:00Z');
    const sent =
      status === 'Draft' ? null : v.sentAt === undefined ? new Date(createdAt.getTime() + DAY) : v.sentAt ? new Date(v.sentAt) : null;
    const executedAt = status === 'Tereksekusi' || status === 'DiRollback' ? new Date((sent ?? createdAt).getTime() + DAY) : null;
    const rolledBackAt = status === 'DiRollback' ? new Date((executedAt as Date).getTime() + DAY) : null;
    await prisma.ddclDocument.create({
      data: {
        id,
        familyId,
        versionNumber: i + 1,
        parentDdclId: i === 0 ? null : ids[i - 1],
        title: v.title ?? (i === 0 ? base : `${base} v${i + 1}`),
        status,
        createdAt,
        sentAt: sent,
        executedAt,
        rolledBackAt,
        createdByUserId: v.creatorId ?? null,
      },
    });
    for (const [n, name] of (v.steps ?? []).entries()) {
      await prisma.checklistItem.create({
        data: { ddclId: id, order: n + 1, stepSnapshot: { id: randomUUID(), name, category: 'Database', kind: 'forward', columns: [], attachments: [], pairedRollback: null }, parameterValues: { secret: 'NILAI-RAHASIA' } },
      });
    }
    ids.push(id);
  }
  return ids;
}

/** An app (viewer, editor and admin accounts exist) and its repository, with the report settings of choice. */
export async function makeU5App(
  prisma: PrismaClient,
  extra: Partial<BuildAppOptions> = {},
  report: Partial<ReportConfig> = {},
): Promise<{ app: AuthApp; repo: Repository }> {
  const cfg = testConfig();
  const merged = { ...cfg.report, ...report };
  const repo = createRepository(prisma, { passwords: cheapPasswords, report: merged });
  const app = await authApp(prisma, extra, repo, testConfig({ report: merged }));
  return { app, repo };
}

export const LIST = '/api/v1/ddcls';

/** GET the list as the given role (default viewer, the lowest role allowed). */
export function getList(app: AuthApp, query = '', role: 'viewer' | 'editor' | 'admin' = 'viewer') {
  return app.rawInject({ method: 'GET', url: `${LIST}${query}`, headers: app.as(role) });
}
