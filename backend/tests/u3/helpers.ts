import type { PrismaClient } from '@prisma/client';
import type { BuildAppOptions } from '../../src/app';
import { createRepository, Repository } from '../../src/repository';
import type { DdclView } from '../../src/ddclRepository';
import type { StepInput } from '../../src/stepRules';
import { ddclBody, validHeader } from '../helpers/ddcl';
import { authApp, AuthApp, cheapPasswords, testConfig } from '../u4/helpers';
import { bundleBody, stepBody } from '../u2/helpers';

export { ddclBody, validHeader };

type Role = 'viewer' | 'editor' | 'admin';

/** An app (accounts viewer/editor/admin already exist) plus the repository it uses. */
export async function makeU3App(
  prisma: PrismaClient,
  extra: Partial<BuildAppOptions> = {},
  lock = { ttlMinutes: 15, renewMinutes: 5 },
): Promise<{ app: AuthApp; repo: Repository }> {
  const repo = createRepository(prisma, { passwords: cheapPasswords, lock });
  const app = await authApp(prisma, extra, repo, testConfig({ lock }));
  return { app, repo };
}

/** Creates a Draft DDCL through the API as the given role (the creator holds the lock). */
export async function makeDdclViaApi(app: AuthApp, as: Role = 'editor', title = 'DDCL', header: Record<string, unknown> = {}) {
  const res = await app.rawInject({
    method: 'POST',
    url: '/api/v1/ddcls',
    headers: app.as(as),
    payload: ddclBody(title, header) as never,
  });
  if (res.statusCode !== 201) throw new Error(`makeDdclViaApi: ${res.statusCode} ${res.body}`);
  return res.json() as DdclView;
}

/** Creates a Draft DDCL straight through the repository for the account of the given role. */
export function makeDdclViaRepo(app: AuthApp, repo: Repository, as: Role = 'editor', title = 'DDCL') {
  return repo.createDdcl({ title, releaseHeader: validHeader() as never }, app.users[as].id);
}

export async function makeStep(repo: Repository, over: Partial<StepInput> = {}) {
  return repo.createStep(stepBody(over));
}

/** A forward step with a rollback partner created in the same call (BR2.9). */
export async function makeStepWithRollback(repo: Repository, name = 'Maju') {
  return repo.createStep(
    stepBody({
      name,
      rollbackStep: { name: `${name} (undo)`, category: 'Database', kind: 'rollback', columns: [{ label: null, lines: ['undo {pod}'] }], attachments: [] },
    }),
  );
}

export async function makeBundle(repo: Repository, forwardStepIds: string[], rollbackStepIds: string[] = [], name = 'Paket') {
  return repo.createBundle(bundleBody({ name, forwardStepIds, rollbackStepIds }));
}

/** Sets lockedAt to `minutesAgo` minutes in the past, by the database clock (BR3.9). */
export async function setLockedAt(prisma: PrismaClient, id: string, minutesAgo: number): Promise<void> {
  await prisma.$executeRaw`UPDATE "DdclDocument" SET "lockedAt" = (now() AT TIME ZONE 'UTC') - make_interval(mins => ${minutesAgo}::int) WHERE "id" = ${id}`;
}

/** Gives the lock to another user as if they held it just now. */
export async function lockAs(prisma: PrismaClient, id: string, userId: string): Promise<void> {
  await prisma.$executeRaw`UPDATE "DdclDocument" SET "lockedByUserId" = ${userId}, "lockedAt" = (now() AT TIME ZONE 'UTC') WHERE "id" = ${id}`;
}

/** Moves a Draft to the given status, with consistent dates (bypasses the routes). */
export async function forceStatus(prisma: PrismaClient, id: string, status: 'Sudah Dikirim' | 'Tereksekusi' | 'Di-rollback'): Promise<void> {
  const exec = status === 'Sudah Dikirim' ? null : '2026-11-02T00:00:00Z';
  const rb = status === 'Di-rollback' ? '2026-11-03T00:00:00Z' : null;
  await prisma.$executeRawUnsafe(
    `UPDATE "DdclDocument" SET "status" = '${status}'::"DdclStatus", "sentAt" = '2026-11-01T00:00:00Z',
     "executedAt" = ${exec ? `'${exec}'` : 'NULL'}, "rolledBackAt" = ${rb ? `'${rb}'` : 'NULL'}, "lockedByUserId" = NULL, "lockedAt" = NULL WHERE "id" = '${id}'`,
  );
}
