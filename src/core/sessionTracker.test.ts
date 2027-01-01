import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTrackerSummary,
  filterAndSortSessions,
  type TrackableSessionSummary,
} from './sessionTracker';

const FIXTURES: TrackableSessionSummary[] = [
  {
    id: 's1',
    path: 'optimize',
    status: 'generated',
    roleTitle: 'Senior Backend Engineer',
    company: 'Northstar Cloud Systems',
    candidateName: 'Elena Rostova',
    atsBefore: 73,
    atsAfter: 97,
    fitLevel: 'strong',
    applicationStage: 'interviewing',
    applicationNote: 'Hiring manager screen scheduled Tuesday.',
    appliedDate: '2026-12-20',
    updatedAt: '2026-12-28T10:00:00.000Z',
  },
  {
    id: 's2',
    path: 'scratch',
    status: 'interviewing',
    roleTitle: 'Junior Full-Stack Engineer',
    company: 'Harbor Studio',
    candidateName: 'Jordan Lee',
    atsBefore: undefined,
    atsAfter: undefined,
    fitLevel: undefined,
    applicationStage: undefined, // legacy session without stage
    updatedAt: '2026-12-29T10:00:00.000Z',
  },
  {
    id: 's3',
    path: 'optimize',
    status: 'review',
    roleTitle: 'Staff ML Architect',
    company: 'VectorLabs',
    candidateName: 'Maya Patel',
    atsBefore: 42,
    atsAfter: undefined,
    fitLevel: 'weak',
    applicationStage: 'applied',
    applicationNote: 'Referral sent via alumni network.',
    appliedDate: '2026-12-22',
    updatedAt: '2026-12-27T10:00:00.000Z',
  },
  {
    id: 's4',
    path: 'optimize',
    status: 'generated',
    roleTitle: 'Platform Engineer',
    company: 'Meridian Data',
    candidateName: 'Elena Rostova',
    atsBefore: 65,
    atsAfter: 82,
    fitLevel: 'moderate',
    applicationStage: 'offer',
    updatedAt: '2026-12-26T10:00:00.000Z',
  },
];

test('filterAndSortSessions matches query across role, company, candidate, and notes', () => {
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { query: 'alumni' }).map((s) => s.id),
    ['s3']
  );
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { query: 'northstar' }).map((s) => s.id),
    ['s1']
  );
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { query: 'elena' }).map((s) => s.id),
    ['s1', 's4']
  );
});

test('filterAndSortSessions filters accurately by workflow status, fit, path, and stage', () => {
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { status: 'generated' }).map((s) => s.id),
    ['s1', 's4']
  );
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { fit: 'weak' }).map((s) => s.id),
    ['s3']
  );
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { path: 'scratch' }).map((s) => s.id),
    ['s2']
  );
  // Missing applicationStage defaults cleanly to 'draft'
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { stage: 'draft' }).map((s) => s.id),
    ['s2']
  );
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { stage: 'offer', fit: 'moderate' }).map((s) => s.id),
    ['s4']
  );
});

test('filterAndSortSessions sorts by ATS score, role title, stage, and recency', () => {
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { sort: 'updated' }).map((s) => s.id),
    ['s2', 's1', 's3', 's4']
  );
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { sort: 'ats-desc' }).map((s) => s.id),
    ['s1', 's4', 's3', 's2']
  );
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { sort: 'ats-asc' }).map((s) => s.id),
    ['s3', 's4', 's1', 's2']
  );
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { sort: 'role-asc' }).map((s) => s.id),
    ['s2', 's4', 's1', 's3']
  );
  assert.deepEqual(
    filterAndSortSessions(FIXTURES, { sort: 'stage' }).map((s) => s.id),
    ['s4', 's1', 's3', 's2']
  );
});

test('computeTrackerSummary aggregates stage counts and average ATS cleanly', () => {
  const summary = computeTrackerSummary(FIXTURES);
  assert.deepEqual(summary, {
    total: 4,
    applied: 1,
    interviewing: 1,
    offers: 1,
    avgAts: 74, // round((97 + 42 + 82) / 3)
  });
});
