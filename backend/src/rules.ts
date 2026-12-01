/** BR1.2: every new DDCL starts as Draft. */
export const INITIAL_STATUS = 'Draft' as const;

// Step validation (BR1.1, extended by BR2.1) lives in stepRules.ts since U2.

export interface HeaderInput {
  date?: string | null;
  startDate?: string | null;
  impactedSystem?: string | null;
  environment?: string | null;
  phaseRelease?: string | null;
  releaseObjective?: string | null;
  technicalChange?: string | null;
}

/** BR1.7: the tab label shown on the compose screen is the Release Header date. */
export function tabLabel(headerDate: string | null | undefined, fallback = ''): string {
  return headerDate && headerDate.trim() !== '' ? headerDate : fallback;
}
