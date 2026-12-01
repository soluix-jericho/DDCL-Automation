import type { AuthApp } from '../u4/helpers';

type Role = 'viewer' | 'editor' | 'admin';
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** Sends a request as the account of the given role (rawInject: no default admin header). */
export function sendAs(app: AuthApp, role: Role, method: Method, url: string, payload?: unknown) {
  return app.rawInject({
    method,
    url: `/api/v1${url}`,
    headers: app.as(role),
    ...(payload === undefined ? {} : { payload: payload as never }),
  });
}
