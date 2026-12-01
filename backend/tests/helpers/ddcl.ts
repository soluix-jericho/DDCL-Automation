/** A complete, valid header (BR3.1): every required field filled, so API tests can create a DDCL in one call. */
export function validHeader(over: Record<string, unknown> = {}) {
  return {
    date: '2026-10-26',
    startDate: '2026-10-26',
    impactedSystem: 'CES',
    environment: 'PROD',
    phaseRelease: 'Phase 1',
    releaseObjective: 'Rilis uji',
    ...over,
  };
}

/** Body of POST /ddcls with a valid header. */
export function ddclBody(title = 'DDCL', header: Record<string, unknown> = {}) {
  return { title, releaseHeader: validHeader(header) };
}
