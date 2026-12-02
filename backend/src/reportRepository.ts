import { Prisma, PrismaClient } from '@prisma/client';
import type { ReportConfig } from './config';
import { isConnectionError } from './db';
import { statusLabel } from './ddclRepository';
import { ServiceBusyError } from './errors';
import { isPoolExhausted } from './libraryTx';
import {
  DdclFamilyRow,
  DdclListPage,
  escapeLikePattern,
  ListQuery,
  PAGE_SIZE,
  STATUS_CYCLE,
  VersionRef,
} from './reportRules';

export const UNKNOWN_CREATOR = 'Tidak diketahui';

/** NFR3.42: a query past its limit (57014, also seen as P2010 on a raw query, or P2028) is "busy", not a crash. */
function isQueryTimeout(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2028') return true;
    if (err.code === 'P2010' && (err.meta as { code?: string } | undefined)?.code === '57014') return true;
  }
  return err instanceof Error && /\b57014\b|statement timeout/i.test(err.message);
}

/** Turns a database failure of the list into the 503 the handler knows; anything else is left as it is (500). */
export function toReportFailure(err: unknown): unknown {
  if (err instanceof ServiceBusyError) return err;
  if (isPoolExhausted(err)) return new ServiceBusyError('pool');
  if (isQueryTimeout(err)) return new ServiceBusyError('report-timeout');
  if (isConnectionError(err)) return new ServiceBusyError('db-unreachable');
  return err;
}

/** Fixed ORDER BY expressions per sortBy; nothing from the request is ever spliced into the SQL (NFR2.62). */
function orderBy(q: ListQuery): Prisma.Sql {
  const dir = Prisma.raw(q.order === 'asc' ? 'ASC' : 'DESC');
  const statusRank = Prisma.raw(
    `CASE "status"::text ${STATUS_CYCLE.map((s, i) => `WHEN '${s}' THEN ${i + 1}`).join(' ')} END`,
  );
  const main = {
    createdAt: Prisma.sql`"createdAt" ${dir}`,
    title: Prisma.sql`lower("title") ${dir}`,
    sentAt: Prisma.sql`"sentAt" ${dir} NULLS LAST`,
    status: Prisma.sql`${statusRank} ${dir}`,
  }[q.sortBy];
  return Prisma.sql`${main}, "createdAt" DESC, "familyId" ASC`;
}

/**
 * Filters on the newest version of each family. A calendar day is the span between two midnights of the
 * configured zone; both ends are computed by the database from the date text, so the column itself is
 * compared as it is (NFR4.41). Columns are timestamp without zone holding UTC, hence the AT TIME ZONE 'UTC'.
 */
function filters(q: ListQuery, timezone: string): Prisma.Sql {
  const conds: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (q.search) {
    conds.push(Prisma.sql`"title" ILIKE ${`%${escapeLikePattern(q.search)}%`} ESCAPE '\\'`);
  }
  if (q.status) conds.push(Prisma.sql`"status" = ${statusLabel(q.status)}::"DdclStatus"`);
  const col = Prisma.raw(q.dateField === 'sent' ? '"sentAt"' : '"createdAt"');
  if (q.dateFrom) {
    conds.push(Prisma.sql`${col} >= ((${q.dateFrom}::date)::timestamp AT TIME ZONE ${timezone}::text) AT TIME ZONE 'UTC'`);
  }
  if (q.dateTo) {
    conds.push(Prisma.sql`${col} < (((${q.dateTo}::date + 1))::timestamp AT TIME ZONE ${timezone}::text) AT TIME ZONE 'UTC'`);
  }
  return Prisma.join(conds, ' AND ');
}

interface PageRow {
  total: number;
  id: string | null;
  familyId: string | null;
  title: string;
  status: string;
  versionNumber: number;
  createdByUserId: string | null;
  createdAt: Date;
  sentAt: Date | null;
}

export function createReportRepository(prisma: PrismaClient, deps: { report: ReportConfig }) {
  const { timezone, statementTimeoutMs, txTimeoutMs } = deps.report;

  return {
    /**
     * The Dashboard list (BR5.1-BR5.10, BR5.16): at most five reads in one REPEATABLE READ, READ ONLY transaction,
     * so total, items and versions come from one snapshot and nothing is written or locked (BR5.9).
     */
    async listDdcls(q: ListQuery): Promise<DdclListPage> {
      try {
        return await prisma.$transaction(
          async (tx) => {
            await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
            await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${Math.floor(statementTimeoutMs)}`); // number from config
            const offset = (q.page - 1) * PAGE_SIZE;

            // 1. Newest version per family, filtered, counted and paged in one statement. The count sits in its own
            //    row set so it is still answered when the requested page lies past the end (no item rows then).
            const rows = await tx.$queryRaw<PageRow[]>`
              WITH latest AS (
                SELECT DISTINCT ON ("familyId") "id", "familyId", "title", "status", "versionNumber",
                       "createdByUserId", "createdAt", "sentAt"
                FROM "DdclDocument" ORDER BY "familyId", "versionNumber" DESC
              ), filtered AS (
                SELECT * FROM latest WHERE ${filters(q, timezone)}
              ), cnt AS (SELECT count(*)::int AS total FROM filtered)
              SELECT cnt.total, p.* FROM cnt
              LEFT JOIN LATERAL (
                SELECT f.*, row_number() OVER (ORDER BY ${orderBy(q)}) AS rn
                FROM filtered f ORDER BY ${orderBy(q)} LIMIT ${PAGE_SIZE} OFFSET ${offset}
              ) p ON TRUE
              ORDER BY p.rn`;
            const total = rows[0]?.total ?? 0;
            const page = rows.filter((r) => r.id !== null);
            if (page.length === 0) return { items: [], total, page: q.page, pageSize: PAGE_SIZE };

            const ids = page.map((r) => r.id as string);
            const familyIds = page.map((r) => r.familyId as string);
            const creatorIds = [...new Set(page.map((r) => r.createdByUserId).filter((x): x is string => x !== null))];

            // 2-5: one statement each for the whole page, so the count of reads does not grow with the rows.
            const users = creatorIds.length
              ? await tx.user.findMany({ where: { id: { in: creatorIds } }, select: { id: true, name: true } })
              : [];
            const counts = await tx.checklistItem.groupBy({
              by: ['ddclId'],
              where: { ddclId: { in: ids } },
              _count: { _all: true },
            });
            // Only the name inside the snapshot is read, never parameterValues (NFR2.63).
            const names = await tx.$queryRaw<Array<{ ddclId: string; name: string }>>`
              SELECT "ddclId", "name" FROM (
                SELECT "ddclId", "stepSnapshot"->>'name' AS "name",
                       row_number() OVER (PARTITION BY "ddclId" ORDER BY "order", "id") AS rn
                FROM "ChecklistItem" WHERE "ddclId" IN (${Prisma.join(ids)})
              ) t WHERE rn <= 3 ORDER BY "ddclId", rn`;
            const versions = await tx.ddclDocument.findMany({
              where: { familyId: { in: familyIds } },
              select: { id: true, familyId: true, versionNumber: true, title: true, status: true },
              orderBy: { versionNumber: 'asc' },
            });

            const userName = new Map(users.map((u) => [u.id, u.name]));
            const countOf = new Map(counts.map((c) => [c.ddclId, c._count._all]));
            const namesOf = new Map<string, string[]>();
            for (const n of names) namesOf.set(n.ddclId, [...(namesOf.get(n.ddclId) ?? []), n.name]);
            const versionsOf = new Map<string, VersionRef[]>();
            for (const v of versions) {
              const ref = { id: v.id, versionNumber: v.versionNumber, title: v.title, status: statusLabel(v.status) };
              versionsOf.set(v.familyId, [...(versionsOf.get(v.familyId) ?? []), ref]);
            }

            const items: DdclFamilyRow[] = page.map((r) => ({
              familyId: r.familyId as string,
              id: r.id as string,
              title: r.title,
              status: statusLabel(r.status),
              versionNumber: r.versionNumber,
              createdByName: (r.createdByUserId && userName.get(r.createdByUserId)) || UNKNOWN_CREATOR,
              createdAt: r.createdAt.toISOString(),
              sentAt: r.sentAt ? r.sentAt.toISOString() : null,
              stepCount: countOf.get(r.id as string) ?? 0,
              stepNames: namesOf.get(r.id as string) ?? [],
              versions: versionsOf.get(r.familyId as string) ?? [],
            }));
            return { items, total, page: q.page, pageSize: PAGE_SIZE };
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
            timeout: txTimeoutMs,
            maxWait: txTimeoutMs,
          },
        );
      } catch (err) {
        throw toReportFailure(err);
      }
    },
  };
}
