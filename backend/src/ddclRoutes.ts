import type { FastifyInstance } from 'fastify';
import {
  validateAddChecklist,
  validateBundleItem,
  validateCreateDdcl,
  validateDates,
  validateItemPatch,
  validateRollbackNote,
} from './ddclRules';
import type { Repository } from './repository';
import type { WriteLimiter } from './writeLimiter';

/** NFR2.41: a DDCL write body is small (values are capped at 50 KB per row); 256 KB leaves room for a header. */
export const DDCL_BODY_LIMIT = 256 * 1024;

interface Deps {
  repo: Repository;
  limiter: WriteLimiter;
}

type IdParams = { Params: { id: string } };
type ItemParams = { Params: { id: string; itemId: string } };
type RollbackParams = { Params: { id: string; rid: string } };

/** Routes of DDCL composition (Contract 3). Role per route lives in roles.ts; status and lock rules in the repository. */
export function registerDdclRoutes(api: FastifyInstance, { repo, limiter }: Deps): void {
  // Separate limiter from the Library's so a large import never holds up saving a DDCL (NFR2.45).
  const write = {
    bodyLimit: DDCL_BODY_LIMIT,
    onRequest: limiter.onRequest,
    onResponse: limiter.release,
    onRequestAbort: limiter.release,
  };
  const who = (request: { auth?: { user: { id: string } } }): string => (request.auth as { user: { id: string } }).user.id;

  api.post('/ddcls', write, async (request, reply) => {
    const input = validateCreateDdcl(request.body);
    return reply.code(201).send(await repo.createDdcl(input, who(request)));
  });

  api.get<IdParams>('/ddcls/:id', async (request) => repo.getDdcl(request.params.id, who(request)));

  api.patch<IdParams>('/ddcls/:id', write, async (request) =>
    repo.patchHeader(request.params.id, who(request), request.body),
  );

  api.delete<IdParams>('/ddcls/:id', write, async (request, reply) => {
    await repo.deleteDdcl(request.params.id, who(request));
    return reply.code(204).send();
  });

  api.post<IdParams>('/ddcls/:id/lock', write, async (request) => repo.acquireLock(request.params.id, who(request)));

  api.delete<IdParams>('/ddcls/:id/lock', write, async (request, reply) => {
    await repo.releaseLock(request.params.id, who(request));
    return reply.code(204).send();
  });

  api.post<IdParams>('/ddcls/:id/checklist-items', write, async (request, reply) =>
    reply.code(201).send(await repo.addChecklistItem(request.params.id, validateAddChecklist(request.body), who(request))),
  );

  api.patch<ItemParams>('/ddcls/:id/checklist-items/:itemId', write, async (request) =>
    repo.patchChecklistItem(request.params.id, request.params.itemId, validateItemPatch(request.body), who(request)),
  );

  api.delete<ItemParams>('/ddcls/:id/checklist-items/:itemId', write, async (request, reply) => {
    await repo.deleteChecklistItem(request.params.id, request.params.itemId, who(request));
    return reply.code(204).send();
  });

  api.post<ItemParams>('/ddcls/:id/checklist-items/:itemId/duplicate', write, async (request, reply) =>
    reply.code(201).send(await repo.duplicateChecklistItem(request.params.id, request.params.itemId, who(request))),
  );

  api.post<IdParams>('/ddcls/:id/bundle-items', write, async (request, reply) => {
    const { bundleId, order } = validateBundleItem(request.body);
    return reply.code(201).send(await repo.installBundle(request.params.id, bundleId, order, who(request)));
  });

  api.patch<RollbackParams>('/ddcls/:id/rollback-items/:rid', write, async (request) =>
    repo.patchRollbackItem(request.params.id, request.params.rid, validateItemPatch(request.body), who(request)),
  );

  api.delete<RollbackParams>('/ddcls/:id/rollback-items/:rid', write, async (request, reply) => {
    await repo.deleteRollbackItem(request.params.id, request.params.rid, who(request));
    return reply.code(204).send();
  });

  api.post<IdParams>('/ddcls/:id/submit', write, async (request) =>
    repo.submit(request.params.id, who(request), validateDates(request.body, ['sentAt'])),
  );

  api.post<IdParams>('/ddcls/:id/execute', write, async (request) =>
    repo.execute(request.params.id, who(request), validateDates(request.body, ['executedAt'])),
  );

  api.post<IdParams>('/ddcls/:id/rollback', write, async (request) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    return repo.rollback(
      request.params.id,
      who(request),
      validateDates(body, ['rolledBackAt']),
      validateRollbackNote(body.rollbackNote),
    );
  });

  api.patch<IdParams>('/ddcls/:id/dates', write, async (request) =>
    repo.patchDates(request.params.id, who(request), request.body),
  );

  api.post<IdParams>('/ddcls/:id/versions', write, async (request, reply) =>
    reply.code(201).send(await repo.createVersion(request.params.id, who(request))),
  );
}
