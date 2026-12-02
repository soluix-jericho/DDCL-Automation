import { Prisma, PrismaClient } from '@prisma/client';
import { isConnectionError, withDb } from './db';
import { createDdclRepository } from './ddclRepository';
import type { EventSink } from './ddclEventLog';
import type { LockConfig } from './lockService';
import { createAccountRepository } from './accountRepository';
import { createAuditRepository } from './auditRepository';
import { createSessionRepository } from './sessionRepository';
import { createHashGate } from './hashGate';
import { createPasswordService, PasswordService } from './passwordService';
import { createBundleRepository } from './bundleRepository';
import { createStepRepository, RepoContext } from './stepRepository';
import { StepSnapshot } from './stepSnapshot';
import { createReportRepository } from './reportRepository';
import type { ReportConfig } from './config';

export interface StepRecord {
  id: string;
  name: string;
  category: string;
  kind: 'forward' | 'rollback';
  pairedRollbackStepId: string | null;
}

export interface HeaderRecord {
  date: string | null;
  startDate: string | null;
  impactedSystem: string | null;
  environment: string | null;
  phaseRelease: string | null;
  releaseObjective: string | null;
  technicalChange: string | null;
}

export interface ChecklistItemRecord {
  id: string;
  ddclId: string;
  /** Null once the step was deleted from the Library; the snapshot below still describes it. */
  stepId: string | null;
  order: number;
  source?: 'step' | 'bundle';
  parameterValues: Record<string, string> | null;
  step?: StepRecord;
}

export interface DdclRecord {
  id: string;
  title: string;
  status: string;
  /** Name of the creator, derived through the User join (not a column). */
  createdBy: string;
  createdByUserId: string | null;
  createdAt: string;
  releaseHeader: HeaderRecord | null;
  checklistItems: ChecklistItemRecord[];
}

export { isConnectionError, withDb };

function dateOut(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

function statusOut(status: string): string {
  return status === 'SudahDikirim' ? 'Sudah Dikirim' : status === 'DiRollback' ? 'Di-rollback' : status;
}

/** The step as the DDCL sees it: always read from the item's own snapshot (BR2.8), never from the Library. */
function stepFromSnapshot(snap: StepSnapshot): StepRecord {
  return {
    id: snap.id,
    name: snap.name,
    category: snap.category,
    kind: snap.kind,
    pairedRollbackStepId: snap.pairedRollback?.id ?? null,
  };
}

type DdclWithRelations = Prisma.DdclDocumentGetPayload<{
  include: { releaseHeader: true; checklistItems: true; createdBy: { select: { name: true } } };
}>;

function toDdcl(d: DdclWithRelations): DdclRecord {
  const h = d.releaseHeader;
  return {
    id: d.id,
    title: d.title,
    status: statusOut(d.status),
    createdBy: d.createdBy?.name ?? '',
    createdByUserId: d.createdByUserId,
    createdAt: d.createdAt.toISOString(),
    releaseHeader: h
      ? {
          date: dateOut(h.date),
          startDate: dateOut(h.startDate),
          impactedSystem: h.impactedSystem,
          environment: h.environment,
          phaseRelease: h.phaseRelease,
          releaseObjective: h.releaseObjective,
          technicalChange: h.technicalChange,
        }
      : null,
    checklistItems: [...d.checklistItems]
      .sort((a, b) => a.order - b.order)
      .map((c) => ({
        id: c.id,
        ddclId: c.ddclId,
        stepId: c.stepId,
        order: c.order,
        source: c.source,
        parameterValues: (c.parameterValues as Record<string, string> | null) ?? null,
        step: stepFromSnapshot(c.stepSnapshot as unknown as StepSnapshot),
      })),
  };
}

export interface RepositoryDeps {
  /** Password hashing; defaults to scrypt N=32768 behind a 2-slot gate. Tests inject a cheaper one. */
  passwords?: PasswordService;
  /** Edit-lock timing (BR3.9); the server passes the configured values, tests may shorten them. */
  lock?: LockConfig;
  /** Dashboard list zone and query limits (U5); defaults match loadReportConfig(). */
  report?: ReportConfig;
}

export function createRepository(prisma: PrismaClient, deps: RepositoryDeps = {}) {
  const include = {
    releaseHeader: true,
    checklistItems: true,
    createdBy: { select: { name: true } },
  } as const;

  // Warnings from Library transactions (deadlock retries) go to whatever logger the app attaches.
  let warnSink: RepoContext['warn'] = () => undefined;
  let eventSink: EventSink = { info: () => undefined, warn: () => undefined };
  const passwords = deps.passwords ?? createPasswordService(createHashGate());
  const ctx: RepoContext = { warn: (obj, msg) => warnSink(obj, msg) };

  return {
    ...createStepRepository(prisma, ctx),
    ...createBundleRepository(prisma, ctx),
    ...createAccountRepository({ prisma, passwords, warn: (obj, msg) => warnSink(obj, msg) }),
    ...createAuditRepository(prisma),
    ...createSessionRepository(prisma),
    ...createDdclRepository(prisma, { lock: deps.lock ?? { ttlMinutes: 15, renewMinutes: 5 }, events: () => eventSink }),
    ...createReportRepository(prisma, {
      report: deps.report ?? { timezone: 'Asia/Jakarta', statementTimeoutMs: 5000, txTimeoutMs: 6000 },
    }),
    passwords,

    /** DdclEventLog goes to whatever logger the app attaches (NFR3.40). */
    setEventSink(sink: EventSink): void {
      eventSink = sink;
    },

    setWarnSink(sink: RepoContext['warn']): void {
      warnSink = sink;
    },

    getDdclForExport(ddclId: string): Promise<DdclRecord | null> {
      return withDb('getDdclForExport', async () => {
        const d = await prisma.ddclDocument.findUnique({ where: { id: ddclId }, include });
        return d ? toDdcl(d) : null;
      });
    },

    async ping(): Promise<void> {
      await withDb('health', () => prisma.$queryRaw`SELECT 1`);
    },
  };
}

export type Repository = ReturnType<typeof createRepository>;
