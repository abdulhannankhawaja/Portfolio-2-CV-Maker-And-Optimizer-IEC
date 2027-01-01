/**
 * Pure filtering, sorting, and lightweight summary helpers for Saved Sessions
 * and the offline-first job application tracker.
 */
import type { ApplicationStage } from './schemas';

export type FitFilter = 'all' | 'strong' | 'moderate' | 'partial' | 'weak';
export type StatusFilter = 'all' | 'interviewing' | 'review' | 'generated';
export type PathFilter = 'all' | 'scratch' | 'optimize';
export type StageFilter = 'all' | ApplicationStage;
export type SessionSortKey = 'updated' | 'ats-desc' | 'ats-asc' | 'role-asc' | 'stage';

export interface TrackableSessionSummary {
  id: string;
  path: 'scratch' | 'optimize';
  status: string;
  roleTitle: string;
  company?: string;
  candidateName: string;
  atsBefore?: number;
  atsAfter?: number;
  fitLevel?: 'strong' | 'moderate' | 'partial' | 'weak';
  applicationStage?: ApplicationStage;
  applicationNote?: string;
  appliedDate?: string;
  updatedAt: string;
}

export const APPLICATION_STAGE_META: ReadonlyArray<{
  value: ApplicationStage;
  label: string;
  rank: number;
}> = [
  { value: 'draft', label: 'Draft', rank: 4 },
  { value: 'applied', label: 'Applied', rank: 3 },
  { value: 'interviewing', label: 'Interviewing', rank: 2 },
  { value: 'offer', label: 'Offer', rank: 1 },
  { value: 'archived', label: 'Archived', rank: 5 },
];

const STAGE_RANK: Record<ApplicationStage, number> = {
  offer: 1,
  interviewing: 2,
  applied: 3,
  draft: 4,
  archived: 5,
};

export function normalizeApplicationStage(stage?: ApplicationStage): ApplicationStage {
  return stage ?? 'draft';
}

export function getDisplayAtsScore(s: Pick<TrackableSessionSummary, 'atsAfter' | 'atsBefore'>): number | null {
  if (typeof s.atsAfter === 'number') return s.atsAfter;
  if (typeof s.atsBefore === 'number') return s.atsBefore;
  return null;
}

export interface SessionFilterOptions {
  query?: string;
  status?: StatusFilter;
  fit?: FitFilter;
  path?: PathFilter;
  stage?: StageFilter;
  sort?: SessionSortKey;
}

export function filterAndSortSessions<T extends TrackableSessionSummary>(
  sessions: T[],
  options: SessionFilterOptions
): T[] {
  const query = (options.query || '').trim().toLowerCase();
  const statusFilter = options.status || 'all';
  const fitFilter = options.fit || 'all';
  const pathFilter = options.path || 'all';
  const stageFilter = options.stage || 'all';
  const sort = options.sort || 'updated';

  const filtered = sessions.filter((s) => {
    const stage = normalizeApplicationStage(s.applicationStage);
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    if (fitFilter !== 'all' && s.fitLevel !== fitFilter) return false;
    if (pathFilter !== 'all' && s.path !== pathFilter) return false;
    if (stageFilter !== 'all' && stage !== stageFilter) return false;

    if (query) {
      const haystack = [
        s.roleTitle,
        s.company || '',
        s.candidateName,
        s.applicationNote || '',
        s.status,
        stage,
        s.fitLevel || '',
        s.path === 'scratch' ? 'path a scratch' : 'path b optimize',
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (sort === 'ats-desc') {
      const sa = getDisplayAtsScore(a) ?? -1;
      const sb = getDisplayAtsScore(b) ?? -1;
      if (sb !== sa) return sb - sa;
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    if (sort === 'ats-asc') {
      const sa = getDisplayAtsScore(a) ?? Number.MAX_SAFE_INTEGER;
      const sb = getDisplayAtsScore(b) ?? Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    if (sort === 'role-asc') {
      const cmp = a.roleTitle.localeCompare(b.roleTitle);
      if (cmp !== 0) return cmp;
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    if (sort === 'stage') {
      const ra = STAGE_RANK[normalizeApplicationStage(a.applicationStage)];
      const rb = STAGE_RANK[normalizeApplicationStage(b.applicationStage)];
      if (ra !== rb) return ra - rb;
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  return sorted;
}

export function computeTrackerSummary(sessions: TrackableSessionSummary[]): {
  total: number;
  applied: number;
  interviewing: number;
  offers: number;
  avgAts: number | null;
} {
  let applied = 0;
  let interviewing = 0;
  let offers = 0;
  let atsSum = 0;
  let atsCount = 0;

  for (const s of sessions) {
    const stage = normalizeApplicationStage(s.applicationStage);
    if (stage === 'applied') applied += 1;
    else if (stage === 'interviewing') interviewing += 1;
    else if (stage === 'offer') offers += 1;

    const score = getDisplayAtsScore(s);
    if (score !== null) {
      atsSum += score;
      atsCount += 1;
    }
  }

  return {
    total: sessions.length,
    applied,
    interviewing,
    offers,
    avgAts: atsCount > 0 ? Math.round(atsSum / atsCount) : null,
  };
}
