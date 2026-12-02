import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ServiceBusyError, ValidationError } from './errors';
import type { Repository } from './repository';
import { logListEvent } from './reportEventLog';
import { DdclListPage, ListQuery, MAX_URL_CHARS, parseListQuery } from './reportRules';

interface Deps {
  repo: Repository;
}

const queryParam = { type: 'string' } as const;

const versionRef = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    versionNumber: { type: 'integer' },
    title: { type: 'string' },
    status: { type: 'string' },
  },
} as const;

/** NFR2.63: the response schema is a whitelist; a field not listed here cannot leave the server. */
const familyRow = {
  type: 'object',
  properties: {
    familyId: { type: 'string' },
    id: { type: 'string' },
    title: { type: 'string' },
    status: { type: 'string' },
    versionNumber: { type: 'integer' },
    createdByName: { type: 'string' },
    createdAt: { type: 'string' },
    sentAt: { type: 'string', nullable: true },
    stepCount: { type: 'integer' },
    stepNames: { type: 'array', items: { type: 'string' } },
    versions: { type: 'array', items: versionRef },
  },
} as const;

const listSchema = {
  querystring: {
    type: 'object',
    properties: {
      search: queryParam,
      status: queryParam,
      dateField: queryParam,
      dateFrom: queryParam,
      dateTo: queryParam,
      sortBy: queryParam,
      order: queryParam,
      page: queryParam,
    },
  },
  response: {
    200: {
      type: 'object',
      properties: {
        items: { type: 'array', items: familyRow },
        total: { type: 'integer' },
        page: { type: 'integer' },
        pageSize: { type: 'integer' },
      },
    },
  },
} as const;

function failureStatus(err: unknown): { status: number; errorClass?: string } {
  if (err instanceof ValidationError) return { status: 400 };
  if (err instanceof ServiceBusyError) return { status: 503, errorClass: err.reason };
  return { status: 500, errorClass: 'unexpected' };
}

/** Only whether a filter was used is logged, never its value (NFR3.45). */
function usage(request: FastifyRequest) {
  const q = (request.query ?? {}) as Record<string, unknown>;
  const set = (k: string) => typeof q[k] === 'string' && (q[k] as string).trim() !== '';
  return { hasSearch: set('search'), hasStatus: set('status'), hasDate: set('dateFrom') || set('dateTo') };
}

/** Contract 5: the Dashboard list. Role per route lives in roles.ts (viewer); this route reads only. */
export function registerReportRoutes(api: FastifyInstance, { repo }: Deps): void {
  api.get(
    '/ddcls',
    {
      schema: listSchema,
      // Route-level hooks run after the session gate's, so a request without a session is a 401 before anything here.
      onRequest: async (request) => {
        if (request.raw.url && request.raw.url.length > MAX_URL_CHARS) {
          throw new ValidationError(`Alamat permintaan lebih dari ${MAX_URL_CHARS} karakter`, ['url']);
        }
      },
      // A repeated parameter (?status=a&status=b) is reduced to its first value before the schema sees it.
      preValidation: async (request) => {
        const q = request.query as Record<string, unknown> | undefined;
        if (!q) return;
        for (const k of Object.keys(q)) if (Array.isArray(q[k])) q[k] = (q[k] as unknown[])[0];
      },
    },
    async (request, reply) => {
      const started = performance.now();
      let parsed: ListQuery | undefined;
      let page: DdclListPage | undefined;
      let failure: { status: number; errorClass?: string } | undefined;
      try {
        parsed = parseListQuery(request.query as Record<string, unknown>);
        page = await repo.listDdcls(parsed);
        return reply.header('Cache-Control', 'no-store').send(page);
      } catch (err) {
        failure = failureStatus(err);
        throw err;
      } finally {
        logListEvent(request.log as never, {
          durationMs: Math.round(performance.now() - started),
          status: failure?.status ?? 200,
          rows: page?.items.length,
          total: page?.total,
          sortBy: parsed?.sortBy,
          page: parsed?.page,
          errorClass: failure?.errorClass,
          ...usage(request),
        });
      }
    },
  );
}
