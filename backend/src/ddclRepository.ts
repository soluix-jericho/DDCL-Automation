import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { withDb } from './db';
import {
  AddChecklistInput,
  assertDateOrder,
  assertHeaderComplete,
  canRevise,
  CreateDdclInput,
  DATE_FIELDS,
  DateField,
  expectedStatus,
  ItemPatch,
  MAX_ITEMS_PER_LIST,
  nextStatus,
  nextVersionTitle,
  StatusAction,
  StatusDates,
  validateDates,
  validateHeaderPatch,
  validateParameterValues,
} from './ddclRules';
import { EventSink, logDdclEvent } from './ddclEventLog';
import { ddclTx } from './ddclTx';
import { DdclConflictError, DdclReadOnlyError, NotFoundError, ValidationError } from './errors';
import { acquireOrRenew, assertLock, LockConfig, lockHeaderRow, lockInfo, LockInfo, release } from './lockService';
import { tabLabel } from './rules';
import type { DbClient } from './stepRepository';
import { buildStepSnapshot, STEP_CONTENT_INCLUDE, StepSnapshot, toStepContent, withoutPair } from './stepSnapshot';
import { extractVariables } from './stepText';

/** DB label (what `status::text` returns) to the Prisma enum name, and back to the Indonesian display text. */
const NAME_OF_LABEL: Record<string, string> = { 'Sudah Dikirim': 'SudahDikirim', 'Di-rollback': 'DiRollback' };
const LABEL_OF_NAME: Record<string, string> = { SudahDikirim: 'Sudah Dikirim', DiRollback: 'Di-rollback' };
const statusName = (label: string): string => NAME_OF_LABEL[label] ?? label;
export const statusLabel = (name: string): string => LABEL_OF_NAME[name] ?? name;

/** BR3.13: the empty Checklist Capture table follows the template's sheet. */
export const CAPTURE_COLUMNS = ['Step', 'Actual Time', 'Capture Before', 'Capture After'] as const;

type Values = Record<string, string | null>;

export interface StepView {
  id: string;
  name: string;
  category: string;
  kind: 'forward' | 'rollback';
  columns: Array<{ label: string | null; lines: string[] }>;
  attachments: Array<{ filename: string; content: string }>;
}

export interface ChecklistItemView {
  id: string;
  ddclId: string;
  stepId: string | null;
  order: number;
  source: 'step' | 'bundle';
  parameterValues: Values | null;
  step: StepView;
  variables: string[];
  /** BR3.6: a source=step row whose Library step has no rollback partner. */
  noRollback: boolean;
  rollbackItemId: string | null;
}

export interface RollbackItemView {
  id: string;
  ddclId: string;
  checklistItemId: string | null;
  order: number;
  source: 'step' | 'bundle';
  parameterValues: Values | null;
  step: StepView;
  variables: string[];
}

export interface VersionRef {
  id: string;
  versionNumber: number;
  title: string;
  status: string;
}

export interface DdclView {
  id: string;
  title: string;
  status: string;
  tabLabel: string;
  createdBy: string;
  createdByUserId: string | null;
  createdAt: string;
  familyId: string;
  versionNumber: number;
  parentDdclId: string | null;
  sentAt: string | null;
  executedAt: string | null;
  rolledBackAt: string | null;
  rollbackNote: string | null;
  releaseHeader: {
    date: string | null;
    startDate: string | null;
    impactedSystem: string | null;
    environment: string | null;
    phaseRelease: string | null;
    releaseObjective: string | null;
    technicalChange: string | null;
  } | null;
  lock: LockInfo;
  checklistItems: ChecklistItemView[];
  rollbackItems: RollbackItemView[];
  versions: VersionRef[];
  capture: { columns: readonly string[]; rows: never[] };
}

export interface ItemOut {
  id: string;
  ddclId: string;
  stepId: string | null;
  order: number;
  source: 'step' | 'bundle';
  parameterValues: Values | null;
  rollbackItemId: string | null;
}

const dateOut = (d: Date | null): string | null => (d ? d.toISOString().slice(0, 10) : null);
const dateIn = (s: string | null | undefined): Date | null => (s ? new Date(`${s}T00:00:00Z`) : null);
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
const asJson = (v: unknown) => v as Prisma.InputJsonValue;
const valuesIn = (v: Values | null) => (v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue));

function viewOfSnapshot(s: StepSnapshot): StepView {
  return { id: s.id, name: s.name, category: s.category, kind: s.kind, columns: s.columns, attachments: s.attachments };
}

export const variablesOf = (s: StepSnapshot): string[] => extractVariables(s.columns.flatMap((c) => c.lines));

/** A rollback row snapshots the partner as a step of its own, without a partner of its own. */
function rollbackSnapshot(partner: NonNullable<StepSnapshot['pairedRollback']>): StepSnapshot {
  return { ...partner, pairedRollback: null };
}

type Table = '"ChecklistItem"' | '"RollbackItem"';

/** BR3.3: shifts the rows at or after `from` by `by` places (insert, or make room for several rows). */
async function shift(tx: DbClient, table: Table, ddclId: string, from: number, by: number): Promise<void> {
  await tx.$executeRaw`UPDATE ${Prisma.raw(table)} SET "order" = "order" + ${by} WHERE "ddclId" = ${ddclId} AND "order" >= ${from}`;
}

/** BR3.3: one set-based UPDATE that numbers the remaining rows 1..n again. */
async function compact(tx: DbClient, table: Table, ddclId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE ${Prisma.raw(table)} t SET "order" = r.rn
    FROM (SELECT "id", row_number() OVER (ORDER BY "order", "id") AS rn FROM ${Prisma.raw(table)} WHERE "ddclId" = ${ddclId}) r
    WHERE t."id" = r."id" AND t."order" <> r.rn`;
}

/** BR3.3: moves one row to position q (clamped to the end); the rows in between shift one place. */
async function move(tx: DbClient, table: Table, ddclId: string, id: string, current: number, q: number): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ n: bigint }>>`
    SELECT count(*) AS n FROM ${Prisma.raw(table)} WHERE "ddclId" = ${ddclId}`;
  const target = Math.min(q, Number(rows[0]?.n ?? 0));
  if (target > current) {
    await tx.$executeRaw`UPDATE ${Prisma.raw(table)} SET "order" = "order" - 1 WHERE "ddclId" = ${ddclId} AND "order" > ${current} AND "order" <= ${target}`;
  } else if (target < current) {
    await tx.$executeRaw`UPDATE ${Prisma.raw(table)} SET "order" = "order" + 1 WHERE "ddclId" = ${ddclId} AND "order" >= ${target} AND "order" < ${current}`;
  }
  await tx.$executeRaw`UPDATE ${Prisma.raw(table)} SET "order" = ${target} WHERE "id" = ${id}`;
  return target;
}

function tooMany(list: string): ValidationError {
  return new ValidationError(`Maksimal ${MAX_ITEMS_PER_LIST} baris ${list} per DDCL`, [list]);
}

export interface DdclRepoDeps {
  lock: LockConfig;
  events: () => EventSink;
}

export function createDdclRepository(prisma: PrismaClient, deps: DdclRepoDeps) {
  const ttl = deps.lock.ttlMinutes;
  const log = (e: Parameters<typeof logDdclEvent>[1]) => logDdclEvent(deps.events(), e);

  /** Reads everything one screen needs: header with lock, both lists and the version family (BR3.15). */
  async function readView(db: DbClient, id: string, userId: string): Promise<DdclView> {
    const [d, lockRows] = await Promise.all([
      db.ddclDocument.findUnique({
        where: { id },
        include: { releaseHeader: true, createdBy: { select: { name: true } } },
      }),
      db.$queryRaw<
        Array<{ holderName: string | null; active: boolean }>
      >`SELECT u."name" AS "holderName", ("lockedAt" IS NOT NULL AND "lockedAt" >= (now() AT TIME ZONE 'UTC') - make_interval(mins => ${ttl}::int)) AS "active"
        FROM "DdclDocument" d LEFT JOIN "User" u ON u."id" = d."lockedByUserId" WHERE d."id" = ${id}`,
    ]);
    if (!d) throw new NotFoundError(`DDCL tidak ditemukan: ${id}`);
    const [items, rollbacks, versions] = await Promise.all([
      db.checklistItem.findMany({ where: { ddclId: id }, orderBy: { order: 'asc' }, include: { rollbackItems: { select: { id: true } } } }),
      db.rollbackItem.findMany({ where: { ddclId: id }, orderBy: { order: 'asc' } }),
      db.ddclDocument.findMany({
        where: { familyId: d.familyId },
        orderBy: { versionNumber: 'asc' },
        select: { id: true, versionNumber: true, title: true, status: true },
      }),
    ]);
    const h = d.releaseHeader;
    const lockRow = lockRows[0] ?? { holderName: null, active: false };
    return {
      id: d.id,
      title: d.title,
      status: statusLabel(d.status),
      tabLabel: tabLabel(dateOut(h?.date ?? null), d.title),
      createdBy: d.createdBy?.name ?? '',
      createdByUserId: d.createdByUserId,
      createdAt: d.createdAt.toISOString(),
      familyId: d.familyId,
      versionNumber: d.versionNumber,
      parentDdclId: d.parentDdclId,
      sentAt: iso(d.sentAt),
      executedAt: iso(d.executedAt),
      rolledBackAt: iso(d.rolledBackAt),
      rollbackNote: d.rollbackNote,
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
      lock: lockInfo(
        { lockedByUserId: d.lockedByUserId, holderName: lockRow.holderName, lockedAt: d.lockedAt, active: lockRow.active },
        userId,
        deps.lock,
      ),
      checklistItems: items.map((c) => {
        const snap = c.stepSnapshot as unknown as StepSnapshot;
        return {
          id: c.id,
          ddclId: c.ddclId,
          stepId: c.stepId,
          order: c.order,
          source: c.source,
          parameterValues: (c.parameterValues as Values | null) ?? null,
          step: viewOfSnapshot(snap),
          variables: variablesOf(snap),
          noRollback: c.source === 'step' && !snap.pairedRollback,
          rollbackItemId: c.rollbackItems[0]?.id ?? null,
        };
      }),
      rollbackItems: rollbacks.map((r) => {
        const snap = r.stepSnapshot as unknown as StepSnapshot;
        return {
          id: r.id,
          ddclId: r.ddclId,
          checklistItemId: r.checklistItemId,
          order: r.order,
          source: r.source,
          parameterValues: (r.parameterValues as Values | null) ?? null,
          step: viewOfSnapshot(snap),
          variables: variablesOf(snap),
        };
      }),
      versions: versions.map((v) => ({ id: v.id, versionNumber: v.versionNumber, title: v.title, status: statusLabel(v.status) })),
      capture: { columns: CAPTURE_COLUMNS, rows: [] },
    };
  }

  const itemOut = (c: {
    id: string;
    ddclId: string;
    stepId: string | null;
    order: number;
    source: 'step' | 'bundle';
    parameterValues: unknown;
  }, rollbackItemId: string | null = null): ItemOut => ({
    id: c.id,
    ddclId: c.ddclId,
    stepId: c.stepId,
    order: c.order,
    source: c.source,
    parameterValues: (c.parameterValues as Values | null) ?? null,
    rollbackItemId,
  });

  /** Snapshots for many steps at once (bundle install): one query for the steps and their rollback partners. */
  async function snapshotsFor(tx: DbClient, stepIds: string[]): Promise<Map<string, StepSnapshot>> {
    const first = await tx.step.findMany({ where: { id: { in: stepIds } }, include: STEP_CONTENT_INCLUDE });
    const partnerIds = first.map((s) => s.pairedRollbackStepId).filter((x): x is string => !!x && !stepIds.includes(x));
    const partners = partnerIds.length
      ? await tx.step.findMany({ where: { id: { in: partnerIds } }, include: STEP_CONTENT_INCLUDE })
      : [];
    const byId = new Map([...first, ...partners].map((s) => [s.id, toStepContent(s)]));
    const out = new Map<string, StepSnapshot>();
    for (const s of first) {
      const partner = s.pairedRollbackStepId ? byId.get(s.pairedRollbackStepId) : undefined;
      out.set(s.id, { ...withoutPair(toStepContent(s)), pairedRollback: partner ? withoutPair(partner) : null });
    }
    return out;
  }

  async function findItem(tx: DbClient, ddclId: string, itemId: string) {
    const item = await tx.checklistItem.findFirst({ where: { id: itemId, ddclId } });
    if (!item) throw new NotFoundError(`Baris checklist tidak ditemukan: ${itemId}`);
    return item;
  }

  async function findRollback(tx: DbClient, ddclId: string, rid: string) {
    const item = await tx.rollbackItem.findFirst({ where: { id: rid, ddclId } });
    if (!item) throw new NotFoundError(`Baris rollback tidak ditemukan: ${rid}`);
    return item;
  }

  async function counts(tx: DbClient, ddclId: string) {
    const [items, rollbacks] = await Promise.all([
      tx.checklistItem.count({ where: { ddclId } }),
      tx.rollbackItem.count({ where: { ddclId } }),
    ]);
    return { items, rollbacks };
  }

  /** Status change shared by execute and rollback; submit has its own lock rules. */
  async function changeStatus(
    action: StatusAction,
    id: string,
    userId: string,
    date: Date | undefined,
    note: string | null,
  ): Promise<DdclView> {
    const from = expectedStatus(action);
    const to = nextStatus(action);
    await withDb(action, () =>
      ddclTx(
        prisma,
        async (tx) => {
          const row = await lockHeaderRow(tx, id, ttl);
          if (statusName(row.status) !== from) {
            throw new DdclConflictError('status_conflict', `Status DDCL saat ini ${statusLabel(statusName(row.status))}.`, {
              status: statusLabel(statusName(row.status)),
            });
          }
          const stamp = date?.toISOString() ?? null;
          if (action === 'submit') {
            await assertLock(tx, id, userId, ttl);
            const d = await tx.ddclDocument.findUniqueOrThrow({ where: { id }, include: { releaseHeader: true } });
            assertHeaderComplete(d.releaseHeader ? { ...d.releaseHeader, date: dateOut(d.releaseHeader.date), startDate: dateOut(d.releaseHeader.startDate) } : null);
            await tx.$executeRaw`
              UPDATE "DdclDocument" SET "status" = 'Sudah Dikirim'::"DdclStatus",
                "sentAt" = COALESCE((${stamp}::timestamptz AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC')),
                "lockedByUserId" = NULL, "lockedAt" = NULL
              WHERE "id" = ${id}`;
          } else if (action === 'execute') {
            if (date) {
              const d = await tx.ddclDocument.findUniqueOrThrow({ where: { id }, select: { sentAt: true } });
              assertDateOrder({ sentAt: d.sentAt, executedAt: date });
            }
            // The database default never goes before the stored earlier date (a sent date may lie in the future).
            await tx.$executeRaw`
              UPDATE "DdclDocument" SET "status" = 'Tereksekusi'::"DdclStatus",
                "executedAt" = COALESCE((${stamp}::timestamptz AT TIME ZONE 'UTC'), GREATEST((now() AT TIME ZONE 'UTC'), "sentAt"))
              WHERE "id" = ${id}`;
          } else {
            if (date) {
              const d = await tx.ddclDocument.findUniqueOrThrow({ where: { id }, select: { sentAt: true, executedAt: true } });
              assertDateOrder({ sentAt: d.sentAt, executedAt: d.executedAt, rolledBackAt: date });
            }
            await tx.$executeRaw`
              UPDATE "DdclDocument" SET "status" = 'Di-rollback'::"DdclStatus", "rollbackNote" = ${note},
                "rolledBackAt" = COALESCE((${stamp}::timestamptz AT TIME ZONE 'UTC'), GREATEST((now() AT TIME ZONE 'UTC'), "executedAt"))
              WHERE "id" = ${id}`;
          }
        },
        { operation: action },
      ),
    );
    log({ event: 'status_changed', ddclId: id, userId, fromStatus: statusLabel(from), toStatus: statusLabel(to) });
    if (action === 'submit') log({ event: 'lock_released', ddclId: id, userId });
    return withDb(action, () => readView(prisma, id, userId));
  }

  return {
    /** BR3.1, BR3.9, BR3.14: the document, its header and the creator's lock in one transaction. Validation is the caller's. */
    createDdcl(input: Pick<CreateDdclInput, 'title'> & { releaseHeader: Partial<CreateDdclInput['releaseHeader']> }, userId: string): Promise<DdclView> {
      const h = input.releaseHeader;
      return withDb('createDdcl', async () => {
        const id = randomUUID();
        await ddclTx(
          prisma,
          async (tx) => {
            await tx.ddclDocument.create({
              data: {
                id,
                familyId: id,
                title: input.title,
                status: 'Draft',
                createdByUserId: userId,
                releaseHeader: {
                  create: {
                    date: dateIn(h.date),
                    startDate: dateIn(h.startDate),
                    impactedSystem: h.impactedSystem ?? null,
                    environment: h.environment ?? null,
                    phaseRelease: h.phaseRelease ?? null,
                    releaseObjective: h.releaseObjective ?? null,
                    technicalChange: h.technicalChange ?? null,
                  },
                },
              },
            });
            await tx.$executeRaw`UPDATE "DdclDocument" SET "lockedByUserId" = ${userId}, "lockedAt" = (now() AT TIME ZONE 'UTC') WHERE "id" = ${id}`;
          },
          { operation: 'createDdcl' },
        );
        log({ event: 'lock_acquired', ddclId: id, userId });
        return readView(prisma, id, userId);
      });
    },

    getDdcl(id: string, userId: string): Promise<DdclView> {
      return withDb('getDdcl', () => readView(prisma, id, userId));
    },

    /** BR3.1 + BR3.10: the merged header must stay complete; only the sent fields are written. */
    patchHeader(id: string, userId: string, body: unknown): Promise<DdclView> {
      return withDb('patchHeader', async () => {
        await ddclTx(
          prisma,
          async (tx) => {
            await assertLock(tx, id, userId, ttl);
            const d = await tx.ddclDocument.findUniqueOrThrow({ where: { id }, include: { releaseHeader: true } });
            const stored = d.releaseHeader
              ? { ...d.releaseHeader, date: dateOut(d.releaseHeader.date), startDate: dateOut(d.releaseHeader.startDate) }
              : null;
            const patch = validateHeaderPatch(body, { title: d.title, header: stored });
            const h = patch.header;
            if (patch.title !== undefined) await tx.ddclDocument.update({ where: { id }, data: { title: patch.title } });
            await tx.releaseHeader.upsert({
              where: { ddclId: id },
              create: { ddclId: id },
              update: {
                ...(h.date !== undefined && { date: dateIn(h.date) }),
                ...(h.startDate !== undefined && { startDate: dateIn(h.startDate) }),
                ...(h.impactedSystem !== undefined && { impactedSystem: h.impactedSystem }),
                ...(h.environment !== undefined && { environment: h.environment }),
                ...(h.phaseRelease !== undefined && { phaseRelease: h.phaseRelease }),
                ...(h.releaseObjective !== undefined && { releaseObjective: h.releaseObjective }),
                ...(h.technicalChange !== undefined && { technicalChange: h.technicalChange }),
              },
            });
          },
          { operation: 'patchHeader' },
        );
        return readView(prisma, id, userId);
      });
    },

    acquireLock(id: string, userId: string): Promise<LockInfo> {
      return withDb('acquireLock', async () => {
        const { acquired } = await ddclTx(prisma, (tx) => acquireOrRenew(tx, id, userId, ttl), { operation: 'lock' });
        if (acquired) log({ event: 'lock_acquired', ddclId: id, userId });
        return (await readView(prisma, id, userId)).lock;
      });
    },

    releaseLock(id: string, userId: string): Promise<void> {
      return withDb('releaseLock', async () => {
        const { released } = await ddclTx(prisma, (tx) => release(tx, id, userId, ttl), { operation: 'unlock' });
        if (released) log({ event: 'lock_released', ddclId: id, userId });
      });
    },

    /** BR3.2: snapshot the step, add the row at its position and the paired rollback row. */
    addChecklistItem(ddclId: string, input: AddChecklistInput, userId: string): Promise<ItemOut> {
      return withDb('addChecklistItem', () =>
        ddclTx(
          prisma,
          async (tx) => {
            await assertLock(tx, ddclId, userId, ttl);
            const snapshot = await buildStepSnapshot(tx, input.stepId);
            if (!snapshot) throw new NotFoundError(`Step tidak ditemukan: ${input.stepId}`);
            if (snapshot.kind === 'rollback') {
              throw new ValidationError('Step rollback masuk lewat pasangan atau bundle, bukan ke checklist.', ['stepId']);
            }
            const values = validateParameterValues(input.parameterValues, variablesOf(snapshot));
            const n = await counts(tx, ddclId);
            if (n.items >= MAX_ITEMS_PER_LIST) throw tooMany('checklist');
            if (snapshot.pairedRollback && n.rollbacks >= MAX_ITEMS_PER_LIST) throw tooMany('rollback');
            const pos = Math.min(input.order ?? n.items + 1, n.items + 1);
            await shift(tx, '"ChecklistItem"', ddclId, pos, 1);
            const id = randomUUID();
            const created = await tx.checklistItem.create({
              data: { id, ddclId, stepId: input.stepId, order: pos, source: 'step', parameterValues: valuesIn(values), stepSnapshot: asJson(snapshot) },
            });
            let rollbackItemId: string | null = null;
            if (snapshot.pairedRollback) {
              rollbackItemId = randomUUID();
              await tx.rollbackItem.create({
                data: {
                  id: rollbackItemId,
                  ddclId,
                  checklistItemId: id,
                  order: n.rollbacks + 1,
                  source: 'step',
                  stepSnapshot: asJson(rollbackSnapshot(snapshot.pairedRollback)),
                },
              });
            }
            return itemOut(created, rollbackItemId);
          },
          { operation: 'addChecklistItem' },
        ),
      );
    },

    /** BR3.3, BR3.4: position and/or the full values object of one checklist row. */
    patchChecklistItem(ddclId: string, itemId: string, patch: ItemPatch, userId: string): Promise<ItemOut> {
      return withDb('patchChecklistItem', () =>
        ddclTx(
          prisma,
          async (tx) => {
            await assertLock(tx, ddclId, userId, ttl);
            const item = await findItem(tx, ddclId, itemId);
            if (patch.hasValues) {
              const values = validateParameterValues(patch.parameterValues, variablesOf(item.stepSnapshot as unknown as StepSnapshot));
              await tx.checklistItem.update({ where: { id: itemId }, data: { parameterValues: valuesIn(values) } });
            }
            if (patch.order !== undefined) await move(tx, '"ChecklistItem"', ddclId, itemId, item.order, patch.order);
            return itemOut(await tx.checklistItem.findUniqueOrThrow({ where: { id: itemId } }));
          },
          { operation: 'patchChecklistItem' },
        ),
      );
    },

    /** BR3.3, BR3.12: deleting a row also removes its paired rollback row; both lists close their gap. */
    deleteChecklistItem(ddclId: string, itemId: string, userId: string): Promise<void> {
      return withDb('deleteChecklistItem', () =>
        ddclTx(
          prisma,
          async (tx) => {
            await assertLock(tx, ddclId, userId, ttl);
            await findItem(tx, ddclId, itemId);
            await tx.checklistItem.delete({ where: { id: itemId } }); // the FK cascade removes the pair
            await compact(tx, '"ChecklistItem"', ddclId);
            await compact(tx, '"RollbackItem"', ddclId);
          },
          { operation: 'deleteChecklistItem' },
        ),
      );
    },

    /** BR3.5: a separate row right below the original, with its own rollback pair when the original has one. */
    duplicateChecklistItem(ddclId: string, itemId: string, userId: string): Promise<ItemOut> {
      return withDb('duplicateChecklistItem', () =>
        ddclTx(
          prisma,
          async (tx) => {
            await assertLock(tx, ddclId, userId, ttl);
            const item = await findItem(tx, ddclId, itemId);
            const pair = await tx.rollbackItem.findFirst({ where: { checklistItemId: itemId } });
            const n = await counts(tx, ddclId);
            if (n.items >= MAX_ITEMS_PER_LIST) throw tooMany('checklist');
            if (pair && n.rollbacks >= MAX_ITEMS_PER_LIST) throw tooMany('rollback');
            await shift(tx, '"ChecklistItem"', ddclId, item.order + 1, 1);
            const id = randomUUID();
            const created = await tx.checklistItem.create({
              data: {
                id,
                ddclId,
                stepId: item.stepId,
                order: item.order + 1,
                source: item.source,
                parameterValues: valuesIn((item.parameterValues as Values | null) ?? null),
                stepSnapshot: asJson(item.stepSnapshot),
              },
            });
            let rollbackItemId: string | null = null;
            if (pair) {
              rollbackItemId = randomUUID();
              await tx.rollbackItem.create({
                data: {
                  id: rollbackItemId,
                  ddclId,
                  checklistItemId: id,
                  order: n.rollbacks + 1,
                  source: pair.source,
                  parameterValues: valuesIn((pair.parameterValues as Values | null) ?? null),
                  stepSnapshot: asJson(pair.stepSnapshot),
                },
              });
            }
            return itemOut(created, rollbackItemId);
          },
          { operation: 'duplicateChecklistItem' },
        ),
      );
    },

    /** BR3.6: forward members become rows; the bundle's own rollback sequence goes to the end of the rollback list. */
    installBundle(ddclId: string, bundleId: string, order: number | undefined, userId: string) {
      return withDb('installBundle', () =>
        ddclTx(
          prisma,
          async (tx) => {
            await assertLock(tx, ddclId, userId, ttl);
            const bundle = await tx.stepBundle.findUnique({
              where: { id: bundleId },
              include: { forwardMembers: { orderBy: { position: 'asc' } }, rollbackMembers: { orderBy: { position: 'asc' } } },
            });
            if (!bundle) throw new NotFoundError(`Bundle tidak ditemukan: ${bundleId}`);
            const fwd = bundle.forwardMembers.map((m) => m.stepId);
            const rb = bundle.rollbackMembers.map((m) => m.stepId);
            const n = await counts(tx, ddclId);
            if (n.items + fwd.length > MAX_ITEMS_PER_LIST) throw tooMany('checklist');
            if (n.rollbacks + rb.length > MAX_ITEMS_PER_LIST) throw tooMany('rollback');
            const snaps = await snapshotsFor(tx, [...new Set([...fwd, ...rb])]);
            const pos = Math.min(order ?? n.items + 1, n.items + 1);
            if (fwd.length > 0) {
              await shift(tx, '"ChecklistItem"', ddclId, pos, fwd.length);
              await tx.checklistItem.createMany({
                data: fwd.map((stepId, i) => ({
                  id: randomUUID(),
                  ddclId,
                  stepId,
                  order: pos + i,
                  source: 'bundle' as const,
                  stepSnapshot: asJson(snaps.get(stepId)),
                })),
              });
            }
            if (rb.length > 0) {
              await tx.rollbackItem.createMany({
                data: rb.map((stepId, i) => {
                  const snap = snaps.get(stepId) as StepSnapshot;
                  return {
                    id: randomUUID(),
                    ddclId,
                    order: n.rollbacks + 1 + i,
                    source: 'bundle' as const,
                    stepSnapshot: asJson({ ...snap, pairedRollback: null }),
                  };
                }),
              });
            }
            return { added: fwd.length, rollbackAdded: rb.length, bundleHasNoRollback: rb.length === 0 };
          },
          { operation: 'installBundle' },
        ),
      );
    },

    patchRollbackItem(ddclId: string, rid: string, patch: ItemPatch, userId: string) {
      return withDb('patchRollbackItem', () =>
        ddclTx(
          prisma,
          async (tx) => {
            await assertLock(tx, ddclId, userId, ttl);
            const item = await findRollback(tx, ddclId, rid);
            if (patch.hasValues) {
              const values = validateParameterValues(patch.parameterValues, variablesOf(item.stepSnapshot as unknown as StepSnapshot));
              await tx.rollbackItem.update({ where: { id: rid }, data: { parameterValues: valuesIn(values) } });
            }
            if (patch.order !== undefined) await move(tx, '"RollbackItem"', ddclId, rid, item.order, patch.order);
            const r = await tx.rollbackItem.findUniqueOrThrow({ where: { id: rid } });
            return {
              id: r.id,
              ddclId: r.ddclId,
              checklistItemId: r.checklistItemId,
              order: r.order,
              source: r.source,
              parameterValues: (r.parameterValues as Values | null) ?? null,
            };
          },
          { operation: 'patchRollbackItem' },
        ),
      );
    },

    deleteRollbackItem(ddclId: string, rid: string, userId: string): Promise<void> {
      return withDb('deleteRollbackItem', () =>
        ddclTx(
          prisma,
          async (tx) => {
            await assertLock(tx, ddclId, userId, ttl);
            await findRollback(tx, ddclId, rid);
            await tx.rollbackItem.delete({ where: { id: rid } });
            await compact(tx, '"RollbackItem"', ddclId);
          },
          { operation: 'deleteRollbackItem' },
        ),
      );
    },

    submit: (id: string, userId: string, dates: StatusDates = {}) =>
      changeStatus('submit', id, userId, dates.sentAt, null),
    execute: (id: string, userId: string, dates: StatusDates = {}) =>
      changeStatus('execute', id, userId, dates.executedAt, null),
    rollback: (id: string, userId: string, dates: StatusDates = {}, note: string | null = null) =>
      changeStatus('rollback', id, userId, dates.rolledBackAt, note),

    /** BR3.7: corrects reached status dates under a row lock; no edit lock needed, never in Draft. */
    patchDates(id: string, userId: string, body: unknown): Promise<DdclView> {
      return withDb('patchDates', async () => {
        const changed = await ddclTx(
          prisma,
          async (tx) => {
            const row = await lockHeaderRow(tx, id, ttl);
            const status = statusName(row.status);
            if (status === 'Draft') throw new DdclReadOnlyError('DDCL Draft belum punya tanggal status.');
            const allowed: DateField[] =
              status === 'SudahDikirim' ? ['sentAt'] : status === 'Tereksekusi' ? ['sentAt', 'executedAt'] : [...DATE_FIELDS];
            const sent = validateDates(body, allowed);
            const fields = DATE_FIELDS.filter((f) => sent[f] !== undefined);
            if (fields.length === 0) throw new ValidationError('Kirim sedikitnya satu tanggal', [...allowed]);
            const stored = await tx.ddclDocument.findUniqueOrThrow({
              where: { id },
              select: { sentAt: true, executedAt: true, rolledBackAt: true },
            });
            assertDateOrder({ ...stored, ...sent });
            await tx.ddclDocument.update({ where: { id }, data: sent });
            return fields;
          },
          { operation: 'patchDates' },
        );
        log({ event: 'dates_changed', ddclId: id, userId, fields: changed });
        return readView(prisma, id, userId);
      });
    },

    /** BR3.14: a Draft copy of the newest version of a sent family, named "<title of v1> v<N>". */
    createVersion(id: string, userId: string): Promise<DdclView> {
      return withDb('createVersion', async () => {
        const newId = randomUUID();
        try {
          await ddclTx(
            prisma,
            async (tx) => {
              const row = await lockHeaderRow(tx, id, ttl);
              if (!canRevise(statusName(row.status))) {
                throw new DdclReadOnlyError('Versi baru hanya bisa dibuat dari DDCL yang sudah dikirim.');
              }
              const src = await tx.ddclDocument.findUniqueOrThrow({
                where: { id },
                include: { releaseHeader: true, family: { select: { title: true } } },
              });
              const latest = await tx.ddclDocument.findFirstOrThrow({
                where: { familyId: src.familyId },
                orderBy: { versionNumber: 'desc' },
                select: { id: true, versionNumber: true },
              });
              if (latest.versionNumber > src.versionNumber) {
                throw new DdclConflictError('newer_version_exists', 'Sudah ada versi yang lebih baru.', { latestId: latest.id });
              }
              const n = src.versionNumber + 1;
              const h = src.releaseHeader;
              await tx.ddclDocument.create({
                data: {
                  id: newId,
                  familyId: src.familyId,
                  versionNumber: n,
                  parentDdclId: src.id,
                  title: nextVersionTitle(src.family.title, n),
                  status: 'Draft',
                  createdByUserId: userId,
                  releaseHeader: h
                    ? {
                        create: {
                          date: h.date,
                          startDate: h.startDate,
                          impactedSystem: h.impactedSystem,
                          environment: h.environment,
                          phaseRelease: h.phaseRelease,
                          releaseObjective: h.releaseObjective,
                          technicalChange: h.technicalChange,
                        },
                      }
                    : undefined,
                },
              });
              await tx.$executeRaw`UPDATE "DdclDocument" SET "lockedByUserId" = ${userId}, "lockedAt" = (now() AT TIME ZONE 'UTC') WHERE "id" = ${newId}`;
              const [items, rollbacks] = await Promise.all([
                tx.checklistItem.findMany({ where: { ddclId: id }, orderBy: { order: 'asc' } }),
                tx.rollbackItem.findMany({ where: { ddclId: id }, orderBy: { order: 'asc' } }),
              ]);
              const newItemId = new Map(items.map((c) => [c.id, randomUUID()]));
              if (items.length > 0) {
                await tx.checklistItem.createMany({
                  data: items.map((c) => ({
                    id: newItemId.get(c.id) as string,
                    ddclId: newId,
                    stepId: c.stepId,
                    order: c.order,
                    source: c.source,
                    parameterValues: valuesIn((c.parameterValues as Values | null) ?? null),
                    stepSnapshot: asJson(c.stepSnapshot),
                  })),
                });
              }
              if (rollbacks.length > 0) {
                await tx.rollbackItem.createMany({
                  data: rollbacks.map((r) => ({
                    id: randomUUID(),
                    ddclId: newId,
                    checklistItemId: r.checklistItemId ? (newItemId.get(r.checklistItemId) ?? null) : null,
                    order: r.order,
                    source: r.source,
                    parameterValues: valuesIn((r.parameterValues as Values | null) ?? null),
                    stepSnapshot: asJson(r.stepSnapshot),
                  })),
                });
              }
            },
            { operation: 'createVersion' },
          );
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            const src = await prisma.ddclDocument.findUnique({ where: { id }, select: { familyId: true } });
            const latest = src
              ? await prisma.ddclDocument.findFirst({ where: { familyId: src.familyId }, orderBy: { versionNumber: 'desc' }, select: { id: true } })
              : null;
            throw new DdclConflictError('newer_version_exists', 'Sudah ada versi yang lebih baru.', { latestId: latest?.id ?? null });
          }
          throw err;
        }
        log({ event: 'version_created', ddclId: id, otherDdclId: newId, userId });
        log({ event: 'lock_acquired', ddclId: newId, userId });
        return readView(prisma, newId, userId);
      });
    },

    /** BR3.16: admin only (the role map), Draft only, never while someone else holds an active lock. */
    deleteDdcl(id: string, userId: string): Promise<void> {
      return withDb('deleteDdcl', async () => {
        await ddclTx(
          prisma,
          async (tx) => {
            const row = await lockHeaderRow(tx, id, ttl);
            if (statusName(row.status) !== 'Draft') throw new DdclReadOnlyError('Hanya DDCL Draft yang bisa dihapus.');
            if (row.lockedByUserId && row.lockedByUserId !== userId && row.active) {
              throw new DdclConflictError('locked_by_other', `DDCL sedang diedit oleh ${row.holderName ?? 'pengguna lain'}.`, {
                lockedBy: row.holderName,
              });
            }
            await tx.rollbackItem.deleteMany({ where: { ddclId: id } });
            await tx.checklistItem.deleteMany({ where: { ddclId: id } });
            await tx.releaseHeader.deleteMany({ where: { ddclId: id } });
            await tx.ddclDocument.delete({ where: { id } });
          },
          { operation: 'deleteDdcl' },
        );
        log({ event: 'ddcl_deleted', ddclId: id, userId });
      });
    },
  };
}

export type DdclRepository = ReturnType<typeof createDdclRepository>;
