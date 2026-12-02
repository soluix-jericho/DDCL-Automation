import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import Fastify, {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  FastifyServerOptions,
} from 'fastify';
import type { AppConfig } from './config';
import { Prisma } from '@prisma/client';
import {
  AccountConflictError,
  ConflictError,
  DdclConflictError,
  DdclReadOnlyError,
  ForbiddenError,
  TooManyAttemptsError,
  UnauthorizedError,
  DatabaseUnavailable,
  NotFoundError,
  RetryExhausted,
  ServiceBusyError,
  TemplateUnavailable,
  ValidationError,
} from './errors';
import { exportDdclToXlsx } from './excel';
import type { Repository } from './repository';
import { registerAuditRoutes } from './auditRoutes';
import { registerAuthRoutes } from './authRoutes';
import { registerLibraryRoutes } from './libraryRoutes';
import { registerSessionGate } from './sessionGate';
import { registerUserRoutes } from './userRoutes';
import { registerDdclRoutes } from './ddclRoutes';
import { logDdclEvent } from './ddclEventLog';
import { registerReportRoutes } from './reportRoutes';
import { createWriteLimiter, WriteLimiter } from './writeLimiter';

export { SESSION_COOKIE } from './sessionToken';
export const GENERIC_ERROR_MESSAGE = 'Terjadi kesalahan pada server. Silakan coba lagi.';
const BUSY_MESSAGE = 'Server sedang sibuk. Coba lagi sebentar lagi.';
export const XLSX_MIME ='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface BuildAppOptions {
  repo: Repository;
  config: AppConfig;
  /** Pino options or false to silence logs (tests). Default: JSON logs to stdout (OBS1.1). */
  logger?: Record<string, unknown> | boolean;
  /** Library write limiter; tests pass their own to observe slots. Default: 4 concurrent writes. */
  writeLimiter?: WriteLimiter;
  /** DDCL write limiter, separate from the Library's (NFR2.45); tests pass their own. Default: 4 concurrent writes. */
  ddclLimiter?: WriteLimiter;
  /** Test seam: sees every registered route, so a test can check that none escapes the gate (NFR5.20). */
  onRoute?: (route: { method: string | string[]; url: string }) => void;
}

/** NFR3.25: second line of defence; the code never logs these fields in the first place. */
const SENSITIVE = ['password', 'currentPassword', 'newPassword', 'passwordHash', 'tokenHash', 'token', 'sessionToken', 'authorization', 'cookie'];

/** NFR3.45: a request is logged by path only; the query string can carry a search text. */
function pathOnly(url: string): string {
  const i = url.indexOf('?');
  return i < 0 ? url : url.slice(0, i);
}

export const defaultLogger = {
  serializers: {
    req: (request: FastifyRequest) =>
      // An object that is not a request (someone logging { req: {...} } by hand) is passed on as it is.
      typeof request?.url !== 'string'
        ? request
        : {
            method: request.method,
            url: pathOnly(request.url),
            hostname: request.hostname,
            remoteAddress: request.ip,
            remotePort: request.socket?.remotePort,
          },
  },
  redact: {
    paths: [
      ...SENSITIVE,
      ...SENSITIVE.map((k) => `*.${k}`),
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
    ],
    censor: '[Redacted]',
  },
  level: process.env.LOG_LEVEL ?? 'info',
  timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
  formatters: { level: (label: string) => ({ level: label }) },
};

function logBoundaryError(
  request: FastifyRequest,
  err: unknown,
  operation: string,
  message: string,
): void {
  const path = pathOnly(request.url);
  // NFR3.45: an error raised while listing may echo the search text, so only its class is logged.
  const safeErr = request.method === 'GET' && path === '/api/v1/ddcls' ? { type: err instanceof Error ? err.name : typeof err } : err;
  request.log.error({ err: safeErr, operation, path, method: request.method }, message);
}

export async function buildApp(opts: BuildAppOptions): Promise<FastifyInstance> {
  const { repo, config } = opts;
  const app = Fastify({
    logger: (opts.logger ?? defaultLogger) as FastifyServerOptions['logger'],
    // NFR2.32: X-Forwarded-For is trusted only when configured.
    trustProxy: config.trustProxy ?? false,
  });

  repo.setWarnSink((obj, msg) => app.log.warn(obj, msg));
  repo.setEventSink(app.log);
  if (opts.onRoute) {
    const seen = opts.onRoute;
    app.addHook('onRoute', (route) => seen({ method: route.method, url: route.url }));
  }

  await app.register(cors, {
    origin: config.allowedOrigins,
    credentials: true,
    allowedHeaders: ['Authorization', 'Content-Type'],
    exposedHeaders: ['Content-Disposition'],
  });
  await app.register(cookie);

  // Central error handler (BR1.1, BR1.4, BR1.5, NFR3.2).
  app.setErrorHandler((err: unknown, request: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof ValidationError) {
      return reply.code(400).send({ error: 'validation_error', message: err.message, fields: err.fields });
    }
    if (err instanceof UnauthorizedError) {
      return reply.code(401).send({ error: 'unauthorized' });
    }
    if (err instanceof DdclReadOnlyError) {
      logDdclEvent(request.log, { event: 'readonly_write_rejected', userId: request.auth?.user.id });
      return reply.code(403).send({ error: 'read_only', message: err.message });
    }
    if (err instanceof DdclConflictError) {
      if (err.code === 'locked_by_other') {
        logDdclEvent(request.log, { event: 'lock_conflict', userId: request.auth?.user.id });
      } else if (err.code === 'newer_version_exists') {
        logDdclEvent(request.log, {
          event: 'newer_version_exists',
          userId: request.auth?.user.id,
          otherDdclId: err.extra.latestId as string | undefined,
        });
      }
      return reply.code(409).send({ error: err.code, message: err.message, ...err.extra });
    }
    if (err instanceof ForbiddenError) {
      return reply.code(403).send({ error: 'forbidden', message: err.message });
    }
    if (err instanceof TooManyAttemptsError) {
      return reply
        .code(429)
        .header('Retry-After', String(err.retryAfterSeconds))
        .send({ error: 'too_many_attempts', message: 'Terlalu banyak percobaan. Coba lagi nanti.' });
    }
    if (err instanceof AccountConflictError) {
      return reply.code(409).send({ error: 'conflict', message: err.message });
    }
    if (err instanceof NotFoundError) {
      return reply.code(404).send({ error: 'not_found', message: err.message });
    }
    if (err instanceof ConflictError) {
      request.log.info({ conflictOn: err.conflictOn, path: pathOnly(request.url) }, 'Library name conflict');
      return reply
        .code(409)
        .send({ error: 'conflict', message: err.message, existing: err.existing, conflictOn: err.conflictOn });
    }
    if (err instanceof RetryExhausted) {
      request.log.warn({ path: pathOnly(request.url), method: request.method }, err.message);
      return reply.code(409).send({
        error: 'retry',
        message: 'Penyimpanan bentrok dengan perubahan lain. Coba simpan lagi.',
      });
    }
    if (err instanceof ServiceBusyError) {
      // The list failures are already logged as an error `ddcl.list` line (NFR3.46); write_busy is for writes.
      if (err.reason !== 'report-timeout' && err.reason !== 'db-unreachable') {
        request.log.warn({ event: 'write_busy', reason: err.reason, path: pathOnly(request.url) }, 'Request rejected: service busy');
      }
      return reply
        .code(503)
        .header('Retry-After', String(err.retryAfterSeconds))
        .send({ error: 'service_busy', message: BUSY_MESSAGE });
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2003') {
        // A step (or other row) the request pointed at was deleted a moment ago.
        return reply.code(404).send({ error: 'not_found', message: 'Data yang dirujuk sudah tidak ada.' });
      }
      if (err.code === 'P2024') {
        request.log.warn({ reason: 'pool', path: pathOnly(request.url) }, 'Library request rejected: pool exhausted');
        return reply
          .code(503)
          .header('Retry-After', '2')
          .send({ error: 'service_busy', message: BUSY_MESSAGE });
      }
    }
    if (err instanceof TemplateUnavailable) {
      logBoundaryError(request, err.originalCause ?? err, 'exportDdcl', 'Excel template unavailable');
      return reply.code(500).send({
        error: 'template_unavailable',
        message: `Template Excel tidak dapat dimuat. Path yang diharapkan: ${err.expectedPath}`,
      });
    }
    if (err instanceof DatabaseUnavailable) {
      logBoundaryError(request, err.originalCause, err.operation, 'Database unavailable');
      return reply.code(500).send({ error: 'internal_error', message: GENERIC_ERROR_MESSAGE });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 413) {
      return reply.code(413).send({ error: 'payload_too_large', message: 'Data yang dikirim terlalu besar.' });
    }
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply.code(status).send({ error: 'bad_request', message: 'Permintaan tidak valid.' });
    }
    logBoundaryError(request, err, 'unhandled', 'Unexpected error');
    return reply.code(500).send({ error: 'internal_error', message: GENERIC_ERROR_MESSAGE });
  });

  app.get('/health', async (request, reply) => {
    try {
      await repo.ping();
      return { status: 'ok' };
    } catch (err) {
      logBoundaryError(request, err instanceof DatabaseUnavailable ? err.originalCause : err, 'health', 'Health check failed');
      return reply.code(503).send({ status: 'unhealthy' });
    }
  });

  await app.register(
    async (api) => {
      // The gate goes first: hooks apply to the routes registered after them (BR4.8).
      registerSessionGate(api, { repo, config });
      registerAuthRoutes(api, { repo, config });
      registerUserRoutes(api, { repo });
      registerAuditRoutes(api, { repo });
      registerLibraryRoutes(api, { repo, limiter: opts.writeLimiter ?? createWriteLimiter() });

      registerDdclRoutes(api, { repo, limiter: opts.ddclLimiter ?? createWriteLimiter() });
      registerReportRoutes(api, { repo });

      api.get<{ Params: { id: string } }>('/ddcls/:id/export', async (request, reply) => {
        const ddcl = await repo.getDdclForExport(request.params.id);
        if (!ddcl) throw new NotFoundError(`DDCL tidak ditemukan: ${request.params.id}`);
        const file = await exportDdclToXlsx(config.templatePath, ddcl);
        return reply
          .header('Content-Type', XLSX_MIME)
          .header('Content-Disposition', `attachment; filename="DDCL-${ddcl.id}.xlsx"`)
          .send(file);
      });
    },
    { prefix: '/api/v1' },
  );

  return app;
}
