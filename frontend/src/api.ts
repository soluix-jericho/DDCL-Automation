export interface Step {
  id: string;
  name: string;
  category: string;
  kind: 'forward' | 'rollback';
  pairedRollbackStepId: string | null;
}

/** BR2.12: fixed list, labels only. */
export const CATEGORIES = ['Database', 'Bastion', 'RabbitMQ', 'Keycloak'] as const;
export type Category = (typeof CATEGORIES)[number];

/** One row of GET /steps: a summary, never step text (NFR1.11). */
export interface StepListItem extends Step {
  columnCount: number;
  attachmentCount: number;
  usageCount: number;
  /** BR2.10: forward step without a rollback partner. */
  missingRollback: boolean;
}

export interface StepColumnData {
  label: string | null;
  lines: string[];
}

export interface AttachmentData {
  filename: string;
  content: string;
}

/** Full step (GET /steps/{id}); `variables` is derived on the server and read-only. */
export interface StepContent extends Step {
  columns: StepColumnData[];
  attachments: AttachmentData[];
  variables: string[];
}

export interface StepDraftBase {
  name: string;
  category: string;
  columns: StepColumnData[];
  attachments: AttachmentData[];
}

/** Body of POST/PATCH /steps. pairedRollbackStepId null clears the pair; rollbackStep creates one atomically. */
export interface StepDraft extends StepDraftBase {
  kind: 'forward' | 'rollback';
  pairedRollbackStepId?: string | null;
  rollbackStep?: StepDraftBase & { kind: 'rollback' };
}

export interface NamedRef {
  id: string;
  name: string;
}

/** BR2.7: what deleting a step will do (GET /steps/{id}/impact) or did (DELETE). */
export interface DeleteImpact {
  usageCount: number;
  checklistItems: number;
  bundlesRemoved: NamedRef[];
  bundlesChanged: NamedRef[];
  pairLost: NamedRef[];
}

export interface BundleListItem {
  id: string;
  name: string;
  category: string | null;
  forwardCount: number;
  rollbackCount: number;
}

export interface BundleDetail {
  id: string;
  name: string;
  category: string | null;
  forward: StepContent[];
  rollback: StepContent[];
}

export interface BundleDraft {
  name: string;
  category: string | null;
  forwardStepIds: string[];
  rollbackStepIds: string[];
}

export interface ListParams {
  q?: string;
  category?: string;
}

export interface ReleaseHeaderInput {
  date?: string;
  startDate?: string;
  impactedSystem?: string;
  environment?: string;
  phaseRelease?: string;
  releaseObjective?: string;
  technicalChange?: string;
}

export type DdclStatus = 'Draft' | 'Sudah Dikirim' | 'Tereksekusi' | 'Di-rollback';

/** BR3.9: what the server says about the edit lock; `renewEveryMs` tells the open screen how often to renew. */
export interface LockInfo {
  lockedBy: string | null;
  lockExpiresAt: string | null;
  lockedByMe: boolean;
  renewEveryMs: number;
}

export interface StepView {
  id: string;
  name: string;
  category: string;
  kind: 'forward' | 'rollback';
  columns: StepColumnData[];
  attachments: AttachmentData[];
}

export type ParameterValues = Record<string, string | null>;

export interface ChecklistItem {
  id: string;
  ddclId: string;
  stepId: string | null;
  order: number;
  source: 'step' | 'bundle';
  parameterValues: ParameterValues | null;
  step: StepView;
  variables: string[];
  /** BR3.6: the Library step has no rollback partner. */
  noRollback: boolean;
  rollbackItemId: string | null;
}

export interface RollbackItem {
  id: string;
  ddclId: string;
  checklistItemId: string | null;
  order: number;
  source: 'step' | 'bundle';
  parameterValues: ParameterValues | null;
  step: StepView;
  variables: string[];
}

export interface VersionRef {
  id: string;
  versionNumber: number;
  title: string;
  status: DdclStatus;
}

export interface ReleaseHeaderView {
  date: string | null;
  startDate: string | null;
  impactedSystem: string | null;
  environment: string | null;
  phaseRelease: string | null;
  releaseObjective: string | null;
  technicalChange: string | null;
}

/** GET /ddcls/{id} (and the body of create, header, status and version routes). */
export interface Ddcl {
  id: string;
  title: string;
  status: DdclStatus;
  /** Name of the creator (derived on the server from the signed-in account). */
  createdBy: string;
  tabLabel: string;
  createdAt: string;
  familyId: string;
  versionNumber: number;
  parentDdclId: string | null;
  sentAt: string | null;
  executedAt: string | null;
  rolledBackAt: string | null;
  rollbackNote: string | null;
  releaseHeader: ReleaseHeaderView | null;
  lock: LockInfo;
  checklistItems: ChecklistItem[];
  rollbackItems: RollbackItem[];
  versions: VersionRef[];
  /** BR3.13: an empty table with the template's columns; v1 stores no capture data. */
  capture: { columns: string[]; rows: unknown[] };
}

export const GENERIC_ERROR = 'Terjadi kesalahan pada server. Silakan coba lagi.';

export const BUSY_MESSAGE = 'Server sedang sibuk. Coba lagi sebentar lagi.';
export const UNAUTHORIZED_MESSAGE = 'Sesi berakhir atau tidak sah. Silakan masuk lagi.';
export const FORBIDDEN_MESSAGE = 'Hak akses tidak cukup untuk aksi ini.';
export const TOO_MANY_MESSAGE = 'Terlalu banyak percobaan, coba lagi nanti.';

/** U4: who may do what. Buttons follow this for convenience; the backend enforces it. */
export type Role = 'admin' | 'editor' | 'viewer';
const ROLE_RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3 };
export const hasRole = (role: Role, min: Role): boolean => ROLE_RANK[role] >= ROLE_RANK[min];

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface AccountUser extends AuthUser {
  status: 'active' | 'inactive';
  createdAt: string;
  lastLoginAt: string | null;
}

export const AUDIT_TYPES = [
  'login_success',
  'login_failed',
  'login_locked',
  'logout',
  'account_created',
  'role_changed',
  'account_deactivated',
  'account_reactivated',
  'password_changed',
  'password_reset_by_admin',
  'lockout_cleared_by_admin',
] as const;
export type AuditType = (typeof AUDIT_TYPES)[number];

export interface AuditEvent {
  id: string;
  occurredAt: string;
  type: AuditType;
  actorUserId: string | null;
  targetUserId: string | null;
  email: string | null;
  ipAddress: string | null;
  detail: string | null;
}

export interface AuditParams {
  type?: string;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

let unauthorizedHandler: (() => void) | null = null;
let forbiddenHandler: (() => void) | null = null;

/** AuthContext registers these: 401 anywhere sends the screen to Login, 403 refreshes the role (read mode). */
export function setAuthHandlers(handlers: { onUnauthorized: (() => void) | null; onForbidden: (() => void) | null }): void {
  unauthorizedHandler = handlers.onUnauthorized;
  forbiddenHandler = handlers.onForbidden;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly fields: string[] = [],
    /** 409 name clash: the full step or bundle that already exists, and which part of the request clashed. */
    public readonly existing: unknown = null,
    public readonly conflictOn: 'step' | 'rollbackStep' | 'bundle' | null = null,
    /** The error code of the body (U3 409s: lock_required, locked_by_other, newer_version_exists, status_conflict). */
    public readonly code: string | null = null,
    /** The whole error body, for the extra fields of a 409 (lockedBy, latestId, status). */
    public readonly data: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function baseUrl(): string {
  return (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

async function readError(res: Response): Promise<ApiError> {
  let body: {
    error?: string;
    message?: string;
    fields?: string[];
    existing?: unknown;
    conflictOn?: 'step' | 'rollbackStep' | 'bundle';
    [extra: string]: unknown;
  } = {};
  try {
    body = await res.json();
  } catch {
    /* non-JSON error body: fall through to defaults */
  }
  if (res.status === 401) return new ApiError(UNAUTHORIZED_MESSAGE, 401);
  // U3: a 403 on a DDCL write carries the reason (read-only); other 403s stay generic.
  if (res.status === 403) return new ApiError(body.error === 'read_only' && body.message ? body.message : FORBIDDEN_MESSAGE, 403);
  if (res.status === 429) return new ApiError(TOO_MANY_MESSAGE, 429);
  if (res.status === 503 && body.error === 'service_busy') {
    // Overload protection: say so, and never retry on our own (a retried write could duplicate data).
    return new ApiError(BUSY_MESSAGE, 503);
  }
  if (res.status >= 500) {
    // BR1.5: generic message only, except for the explicit template error that tells the operator what to fix.
    const message = body.error === 'template_unavailable' && body.message ? body.message : GENERIC_ERROR;
    return new ApiError(message, res.status);
  }
  return new ApiError(
    body.message ?? 'Permintaan tidak valid.',
    res.status,
    body.fields ?? [],
    body.existing ?? null,
    body.conflictOn ?? null,
    body.error ?? null,
    body as Record<string, unknown>,
  );
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}${path}`, { credentials: 'include', ...init });
  } catch {
    throw new ApiError(GENERIC_ERROR, 0);
  }
  if (!res.ok) {
    const err = await readError(res);
    // A failed login is a 401 about the credentials, not about an expired session.
    if (err.status === 401 && path !== '/api/v1/auth/login') unauthorizedHandler?.();
    if (err.status === 403) forbiddenHandler?.();
    throw err;
  }
  return res;
}

function json(body: unknown, method = 'POST'): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function query(params: ListParams): string {
  const usp = new URLSearchParams();
  if (params.q) usp.set('q', params.q);
  if (params.category) usp.set('category', params.category);
  const s = usp.toString();
  return s ? `?${s}` : '';
}

// No automatic retry on any write, 503 included (a retried write could duplicate data).
export async function listSteps(params: ListParams = {}): Promise<StepListItem[]> {
  return (await request(`/api/v1/steps${query(params)}`)).json();
}

export async function getStep(id: string): Promise<StepContent> {
  return (await request(`/api/v1/steps/${encodeURIComponent(id)}`)).json();
}

export async function createStep(input: StepDraft): Promise<StepContent> {
  return (await request('/api/v1/steps', json(input))).json();
}

export async function updateStep(id: string, input: StepDraft): Promise<StepContent> {
  return (await request(`/api/v1/steps/${encodeURIComponent(id)}`, json(input, 'PATCH'))).json();
}

export async function getStepImpact(id: string): Promise<DeleteImpact> {
  return (await request(`/api/v1/steps/${encodeURIComponent(id)}/impact`)).json();
}

export async function deleteStep(id: string): Promise<{ id: string; impact: DeleteImpact }> {
  return (await request(`/api/v1/steps/${encodeURIComponent(id)}`, { method: 'DELETE' })).json();
}

export async function listBundles(params: ListParams = {}): Promise<BundleListItem[]> {
  return (await request(`/api/v1/bundles${query(params)}`)).json();
}

export async function getBundle(id: string): Promise<BundleDetail> {
  return (await request(`/api/v1/bundles/${encodeURIComponent(id)}`)).json();
}

export async function createBundle(input: BundleDraft): Promise<BundleDetail> {
  return (await request('/api/v1/bundles', json(input))).json();
}

export async function updateBundle(id: string, input: BundleDraft): Promise<BundleDetail> {
  return (await request(`/api/v1/bundles/${encodeURIComponent(id)}`, json(input, 'PATCH'))).json();
}

export async function deleteBundle(id: string): Promise<void> {
  await request(`/api/v1/bundles/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function createDdcl(input: {
  title: string;
  releaseHeader: ReleaseHeaderInput;
}): Promise<Ddcl> {
  return (await request('/api/v1/ddcls', json(input))).json();
}

const ddclPath = (id: string) => `/api/v1/ddcls/${encodeURIComponent(id)}`;

// U3: no retry on any of these writes (a retried write could duplicate a row); only GET may be repeated by the caller.
export async function getDdcl(id: string): Promise<Ddcl> {
  return (await request(ddclPath(id))).json();
}

/** U5: one row of the Dashboard list, a version family shown through its newest version (BR5.1). */
export interface DdclFamilyRow {
  familyId: string;
  id: string;
  title: string;
  status: DdclStatus;
  versionNumber: number;
  createdByName: string;
  createdAt: string;
  sentAt: string | null;
  stepCount: number;
  stepNames: string[];
  versions: VersionRef[];
}

export interface DdclListPage {
  items: DdclFamilyRow[];
  total: number;
  page: number;
  pageSize: number;
}

/** Status values the list filter accepts (the code names of the four statuses). */
export type DdclStatusFilter = 'Draft' | 'SudahDikirim' | 'Tereksekusi' | 'DiRollback';

export interface DdclListParams {
  search?: string;
  status?: DdclStatusFilter | '';
  dateField?: 'created' | 'sent';
  dateFrom?: string;
  dateTo?: string;
  sortBy?: 'createdAt' | 'title' | 'sentAt' | 'status';
  order?: 'asc' | 'desc';
  page?: number;
}

/** U5 Contract 5: read only. `signal` lets the screen drop a request that a newer one has replaced (NFR1.43). */
export async function listDdcls(
  params: DdclListParams = {},
  signal?: AbortSignal,
): Promise<DdclListPage> {
  const usp = new URLSearchParams();
  const search = params.search?.trim();
  if (search) usp.set('search', search);
  if (params.status) usp.set('status', params.status);
  // The date field only matters together with a date.
  if (params.dateFrom || params.dateTo) usp.set('dateField', params.dateField ?? 'created');
  if (params.dateFrom) usp.set('dateFrom', params.dateFrom);
  if (params.dateTo) usp.set('dateTo', params.dateTo);
  if (params.sortBy) usp.set('sortBy', params.sortBy);
  if (params.order) usp.set('order', params.order);
  if (params.page && params.page > 1) usp.set('page', String(params.page));
  const qs = usp.toString();
  return (await request(`/api/v1/ddcls${qs ? `?${qs}` : ''}`, { signal })).json();
}

export async function patchHeader(
  id: string,
  input: { title?: string; releaseHeader?: ReleaseHeaderInput },
): Promise<Ddcl> {
  return (await request(ddclPath(id), json(input, 'PATCH'))).json();
}

export async function lockDdcl(id: string): Promise<LockInfo> {
  return (await request(`${ddclPath(id)}/lock`, { method: 'POST' })).json();
}

export async function unlockDdcl(id: string): Promise<void> {
  await request(`${ddclPath(id)}/lock`, { method: 'DELETE' });
}

export interface ItemResult {
  id: string;
  order: number;
  parameterValues: ParameterValues | null;
  rollbackItemId?: string | null;
}

export async function addChecklistItem(
  ddclId: string,
  input: { stepId: string; order?: number; parameterValues?: ParameterValues },
): Promise<ItemResult> {
  return (await request(`${ddclPath(ddclId)}/checklist-items`, json(input))).json();
}

export async function patchChecklistItem(
  ddclId: string,
  itemId: string,
  input: { order?: number; parameterValues?: ParameterValues },
): Promise<ItemResult> {
  return (await request(`${ddclPath(ddclId)}/checklist-items/${encodeURIComponent(itemId)}`, json(input, 'PATCH'))).json();
}

export async function deleteChecklistItem(ddclId: string, itemId: string): Promise<void> {
  await request(`${ddclPath(ddclId)}/checklist-items/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
}

export async function duplicateChecklistItem(ddclId: string, itemId: string): Promise<ItemResult> {
  return (await request(`${ddclPath(ddclId)}/checklist-items/${encodeURIComponent(itemId)}/duplicate`, { method: 'POST' })).json();
}

export async function installBundle(
  ddclId: string,
  input: { bundleId: string; order?: number },
): Promise<{ added: number; rollbackAdded: number; bundleHasNoRollback: boolean }> {
  return (await request(`${ddclPath(ddclId)}/bundle-items`, json(input))).json();
}

export async function patchRollbackItem(
  ddclId: string,
  rid: string,
  input: { order?: number; parameterValues?: ParameterValues },
): Promise<ItemResult> {
  return (await request(`${ddclPath(ddclId)}/rollback-items/${encodeURIComponent(rid)}`, json(input, 'PATCH'))).json();
}

export async function deleteRollbackItem(ddclId: string, rid: string): Promise<void> {
  await request(`${ddclPath(ddclId)}/rollback-items/${encodeURIComponent(rid)}`, { method: 'DELETE' });
}

export async function submitDdcl(id: string, input: { sentAt?: string } = {}): Promise<Ddcl> {
  return (await request(`${ddclPath(id)}/submit`, json(input))).json();
}

export async function executeDdcl(id: string, input: { executedAt?: string } = {}): Promise<Ddcl> {
  return (await request(`${ddclPath(id)}/execute`, json(input))).json();
}

export async function rollbackDdcl(
  id: string,
  input: { rolledBackAt?: string; rollbackNote?: string } = {},
): Promise<Ddcl> {
  return (await request(`${ddclPath(id)}/rollback`, json(input))).json();
}

export async function patchDates(
  id: string,
  input: { sentAt?: string; executedAt?: string; rolledBackAt?: string },
): Promise<Ddcl> {
  return (await request(`${ddclPath(id)}/dates`, json(input, 'PATCH'))).json();
}

export async function createVersion(id: string): Promise<Ddcl> {
  return (await request(`${ddclPath(id)}/versions`, { method: 'POST' })).json();
}

export async function deleteDdcl(id: string): Promise<void> {
  await request(ddclPath(id), { method: 'DELETE' });
}

export async function exportDdcl(ddclId: string): Promise<{ blob: Blob; fileName: string }> {
  const res = await request(`/api/v1/ddcls/${ddclId}/export`);
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  return { blob: await res.blob(), fileName: match?.[1] ?? `DDCL-${ddclId}.xlsx` };
}

// --- U4: sessions and accounts. The session token lives only in the httpOnly cookie; nothing is stored here.

export async function login(email: string, password: string): Promise<AuthUser> {
  return ((await (await request('/api/v1/auth/login', json({ email, password }))).json()) as { user: AuthUser }).user;
}

export async function logout(): Promise<void> {
  await request('/api/v1/auth/logout', { method: 'POST' });
}

export async function getMe(): Promise<AuthUser> {
  return (await request('/api/v1/auth/me')).json();
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await request('/api/v1/auth/password', json({ currentPassword, newPassword }));
}

export async function listUsers(): Promise<AccountUser[]> {
  return (await request('/api/v1/users')).json();
}

export async function createUser(input: {
  name: string;
  email: string;
  role: Role;
  password: string;
}): Promise<AccountUser> {
  return (await request('/api/v1/users', json(input))).json();
}

export async function patchUser(
  id: string,
  input: { role?: Role; status?: 'inactive' },
): Promise<AccountUser> {
  return (await request(`/api/v1/users/${encodeURIComponent(id)}`, json(input, 'PATCH'))).json();
}

export async function resetUserPassword(id: string, newPassword: string): Promise<void> {
  await request(`/api/v1/users/${encodeURIComponent(id)}/password`, json({ newPassword }));
}

export async function unlockUser(id: string): Promise<void> {
  await request(`/api/v1/users/${encodeURIComponent(id)}/unlock`, { method: 'POST' });
}

export async function listAuditEvents(
  params: AuditParams = {},
): Promise<{ items: AuditEvent[]; nextCursor: string | null }> {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') usp.set(k, String(v));
  const q = usp.toString();
  return (await request(`/api/v1/audit-events${q ? `?${q}` : ''}`)).json();
}
