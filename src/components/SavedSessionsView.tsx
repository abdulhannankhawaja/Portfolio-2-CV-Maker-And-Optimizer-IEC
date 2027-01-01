import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  Check,
  Search,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { ApplicationStage } from '../core/schemas';
import {
  APPLICATION_STAGE_META,
  computeTrackerSummary,
  filterAndSortSessions,
  normalizeApplicationStage,
  type FitFilter,
  type PathFilter,
  type SessionSortKey,
  type StageFilter,
  type StatusFilter,
} from '../core/sessionTracker';
import { api, type SessionSummary } from '../lib/api';

const STAGE_TEXT_CLASS: Record<ApplicationStage, string> = {
  draft: 'text-slate-700 dark:text-slate-300',
  applied: 'text-amber-700 dark:text-amber-400',
  interviewing: 'text-indigo-700 dark:text-indigo-300',
  offer: 'text-emerald-700 dark:text-emerald-400',
  archived: 'text-slate-400 dark:text-slate-500',
};

const FIT_TEXT_CLASS: Record<string, string> = {
  strong: 'text-emerald-700 dark:text-emerald-400',
  moderate: 'text-amber-700 dark:text-amber-400',
  partial: 'text-orange-700 dark:text-orange-400',
  weak: 'text-red-700 dark:text-red-400',
};

export function SavedSessionsView({
  onResume,
  onNewSession,
  onNotify,
  refreshKey,
}: {
  onResume: (id: string) => void;
  onNewSession: () => void;
  onNotify: (msg: string) => void;
  refreshKey: string;
}) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Search, filter & sort state
  const [query, setQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [fitFilter, setFitFilter] = useState<FitFilter>('all');
  const [pathFilter, setPathFilter] = useState<PathFilter>('all');
  const [sortBy, setSortBy] = useState<SessionSortKey>('updated');

  // Minimal inline note editor state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [dateDraft, setDateDraft] = useState('');

  async function load() {
    setLoading(true);
    try {
      const res = await api.listSessions();
      setSessions(res.sessions);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [refreshKey]);

  const trackerSummary = useMemo(() => computeTrackerSummary(sessions), [sessions]);

  const visibleSessions = useMemo(
    () =>
      filterAndSortSessions(sessions, {
        query,
        stage: stageFilter,
        status: statusFilter,
        fit: fitFilter,
        path: pathFilter,
        sort: sortBy,
      }),
    [sessions, query, stageFilter, statusFilter, fitFilter, pathFilter, sortBy]
  );

  const hasActiveFilters =
    query.trim().length > 0 ||
    stageFilter !== 'all' ||
    statusFilter !== 'all' ||
    fitFilter !== 'all' ||
    pathFilter !== 'all';

  function resetFilters() {
    setQuery('');
    setStageFilter('all');
    setStatusFilter('all');
    setFitFilter('all');
    setPathFilter('all');
    setSortBy('updated');
  }

  function toggleHeaderSort(key: SessionSortKey) {
    if (key === 'ats-desc') {
      setSortBy((prev) => (prev === 'ats-desc' ? 'ats-asc' : 'ats-desc'));
      return;
    }
    setSortBy((prev) => (prev === key ? 'updated' : key));
  }

  async function handleStageChange(sessionId: string, nextStage: ApplicationStage) {
    setSavingId(sessionId);
    try {
      const updated = await api.updateSessionTracking(sessionId, { applicationStage: nextStage });
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? updated : s)));
      const label = APPLICATION_STAGE_META.find((m) => m.value === nextStage)?.label ?? nextStage;
      onNotify(`Stage updated to ${label}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update application stage.');
    } finally {
      setSavingId(null);
    }
  }

  function openNoteEditor(s: SessionSummary) {
    if (editingNoteId === s.id) {
      setEditingNoteId(null);
      return;
    }
    setEditingNoteId(s.id);
    setNoteDraft(s.applicationNote || '');
    setDateDraft(s.appliedDate || '');
  }

  async function handleSaveNote(sessionId: string) {
    setSavingId(sessionId);
    try {
      const updated = await api.updateSessionTracking(sessionId, {
        applicationNote: noteDraft,
        appliedDate: dateDraft,
      });
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? updated : s)));
      setEditingNoteId(null);
      onNotify('Application note saved.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save application note.');
    } finally {
      setSavingId(null);
    }
  }

  async function handleDelete(id: string) {
    try {
      await api.deleteSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (editingNoteId === id) setEditingNoteId(null);
      onNotify('Session deleted permanently.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not delete session.');
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
            Privacy-First Workspace &amp; Job Application Tracker
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Saved sessions
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Search, filter, and track every CV draft from initial tailoring through offer — saved offline locally.
          </p>
        </div>
        <button
          type="button"
          onClick={onNewSession}
          className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 whitespace-nowrap dark:bg-indigo-600 dark:hover:bg-indigo-500"
        >
          New session
        </button>
      </div>

      {/* Compact inline tracker counts */}
      {!loading && sessions.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
          <span>
            <strong className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {trackerSummary.total}
            </strong>{' '}
            total
          </span>
          <span>
            <strong className="font-mono text-sm font-semibold tabular-nums text-amber-700 dark:text-amber-400">
              {trackerSummary.applied}
            </strong>{' '}
            applied
          </span>
          <span>
            <strong className="font-mono text-sm font-semibold tabular-nums text-indigo-700 dark:text-indigo-300">
              {trackerSummary.interviewing}
            </strong>{' '}
            interviewing
          </span>
          <span>
            <strong className="font-mono text-sm font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {trackerSummary.offers}
            </strong>{' '}
            {trackerSummary.offers === 1 ? 'offer' : 'offers'}
          </span>
          {trackerSummary.avgAts !== null && (
            <span className="sm:ml-auto">
              Avg ATS:{' '}
              <strong className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {trackerSummary.avgAts}/100
              </strong>
            </span>
          )}
        </div>
      )}

      {/* Search & Filter Toolbar */}
      {!loading && sessions.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="grid gap-2.5 lg:grid-cols-[1fr_auto_auto_auto_auto_auto]">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search saved sessions"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search role, company, or note..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-9 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:contents">
              <select
                aria-label="Filter by application stage"
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value as StageFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500"
              >
                <option value="all">Stage: All</option>
                {APPLICATION_STAGE_META.map((m) => (
                  <option key={m.value} value={m.value}>
                    Stage: {m.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by workflow status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500"
              >
                <option value="all">Status: All</option>
                <option value="generated">Status: Generated</option>
                <option value="review">Status: Review</option>
                <option value="interviewing">Status: Interviewing</option>
              </select>

              <select
                aria-label="Filter by ATS fit"
                value={fitFilter}
                onChange={(e) => setFitFilter(e.target.value as FitFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500"
              >
                <option value="all">Fit: All</option>
                <option value="strong">Fit: Strong</option>
                <option value="moderate">Fit: Moderate</option>
                <option value="partial">Fit: Partial</option>
                <option value="weak">Fit: Weak</option>
              </select>

              <select
                aria-label="Filter by workflow path"
                value={pathFilter}
                onChange={(e) => setPathFilter(e.target.value as PathFilter)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500"
              >
                <option value="all">Path: All</option>
                <option value="optimize">Path B · Optimize</option>
                <option value="scratch">Path A · Scratch</option>
              </select>

              <select
                aria-label="Sort sessions"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SessionSortKey)}
                className="col-span-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500 sm:col-span-1"
              >
                <option value="updated">Sort: Recent</option>
                <option value="ats-desc">Sort: Highest ATS</option>
                <option value="ats-asc">Sort: Lowest ATS</option>
                <option value="stage">Sort: App Stage</option>
                <option value="role-asc">Sort: Role A–Z</option>
              </select>
            </div>
          </div>

          {hasActiveFilters && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>
                Showing <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{visibleSessions.length}</strong> of{' '}
                <strong className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{sessions.length}</strong> sessions
              </span>
              <button
                type="button"
                onClick={resetFilters}
                className="font-medium text-indigo-700 hover:text-indigo-800 dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                Reset filters
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      {loading ? (
        <div className="h-40 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
      ) : sessions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">No saved sessions yet</p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Start a Path A interview or Path B optimization to save and track your applications anytime.
          </p>
          <button
            type="button"
            onClick={onNewSession}
            className="mt-4 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            Create first CV session
          </button>
        </div>
      ) : visibleSessions.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            No sessions match your current search or filters
          </p>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Try clearing a filter or broadening your search term.
          </p>
          <button
            type="button"
            onClick={resetFilters}
            className="mt-4 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
              <tr>
                <th className="min-w-[220px] px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('role-asc')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Role / Candidate
                    <ArrowUpDown className="h-3 w-3 opacity-60" />
                  </button>
                </th>
                <th className="px-3 py-3 whitespace-nowrap">Path</th>
                <th className="px-3 py-3 whitespace-nowrap">Status</th>
                <th className="px-3 py-3 whitespace-nowrap">Fit</th>
                <th className="px-3 py-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('stage')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    Stage
                    <ArrowUpDown className="h-3 w-3 opacity-60" />
                  </button>
                </th>
                <th className="px-3 py-3 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleHeaderSort('ats-desc')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100"
                  >
                    ATS
                    <ArrowUpDown className="h-3 w-3 opacity-60" />
                  </button>
                </th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleSessions.map((s) => {
                const stage = normalizeApplicationStage(s.applicationStage);
                const isEditingNote = editingNoteId === s.id;
                const isBusy = savingId === s.id;
                return (
                  <Fragment key={s.id}>
                    <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="min-w-[220px] px-4 py-3 align-top">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{s.roleTitle}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {s.candidateName}
                          {s.company ? ` · ${s.company}` : ''}
                          {s.appliedDate ? ` · Applied ${s.appliedDate}` : ''}
                        </div>
                        {s.applicationNote && !isEditingNote && (
                          <p className="mt-1 line-clamp-1 max-w-md text-xs text-slate-600 dark:text-slate-400">
                            {s.applicationNote}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top text-xs text-slate-600 whitespace-nowrap dark:text-slate-300">
                        {s.path === 'scratch' ? 'Path A' : 'Path B'}
                      </td>
                      <td className="px-3 py-3 align-top text-xs font-medium capitalize text-slate-700 whitespace-nowrap dark:text-slate-300">
                        {s.status}
                      </td>
                      <td className="px-3 py-3 align-top text-xs font-medium capitalize whitespace-nowrap">
                        {s.fitLevel ? (
                          <span className={FIT_TEXT_CLASS[s.fitLevel] || 'text-slate-600 dark:text-slate-400'}>
                            {s.fitLevel}
                          </span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top whitespace-nowrap">
                        <select
                          aria-label={`Application stage for ${s.roleTitle}`}
                          value={stage}
                          disabled={isBusy}
                          onChange={(e) => handleStageChange(s.id, e.target.value as ApplicationStage)}
                          className={`rounded-md border border-slate-200 bg-transparent px-2 py-1 text-xs font-medium focus:border-indigo-600 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:focus:border-indigo-500 ${STAGE_TEXT_CLASS[stage]}`}
                        >
                          {APPLICATION_STAGE_META.map((m) => (
                            <option key={m.value} value={m.value} className="text-slate-900 dark:bg-slate-900 dark:text-slate-100">
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3 align-top text-right font-mono text-xs tabular-nums text-slate-900 whitespace-nowrap dark:text-slate-100">
                        {typeof s.atsAfter === 'number'
                          ? typeof s.atsBefore === 'number'
                            ? `${s.atsBefore} → ${s.atsAfter}`
                            : s.atsAfter
                          : typeof s.atsBefore === 'number'
                          ? s.atsBefore
                          : '—'}
                      </td>
                      <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={s.applicationNote ? `Edit note for ${s.roleTitle}` : `Add note for ${s.roleTitle}`}
                            aria-expanded={isEditingNote}
                            onClick={() => openNoteEditor(s)}
                            title={s.applicationNote ? 'Edit application note' : 'Add application note'}
                            className={`rounded-md p-1.5 transition-colors ${
                              isEditingNote || s.applicationNote
                                ? 'text-indigo-700 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60'
                                : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                            }`}
                          >
                            <StickyNote className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onResume(s.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            Resume <ArrowRight className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete session ${s.roleTitle}`}
                            onClick={() => handleDelete(s.id)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:text-slate-500 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isEditingNote && (
                      <tr className="bg-slate-50/80 dark:bg-slate-800/40">
                        <td colSpan={7} className="px-4 py-3">
                          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                            <div className="min-w-0 flex-1">
                              <label
                                htmlFor={`note-input-${s.id}`}
                                className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
                              >
                                Application note (saved locally)
                              </label>
                              <input
                                id={`note-input-${s.id}`}
                                type="text"
                                maxLength={400}
                                value={noteDraft}
                                onChange={(e) => setNoteDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') setEditingNoteId(null);
                                  if (e.key === 'Enter') handleSaveNote(s.id);
                                }}
                                placeholder="e.g., Referred by Sarah · Tech screen next Tuesday"
                                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                              />
                            </div>
                            <div className="sm:w-40">
                              <label
                                htmlFor={`date-input-${s.id}`}
                                className="block text-[11px] font-medium text-slate-600 dark:text-slate-300"
                              >
                                Applied date
                              </label>
                              <input
                                id={`date-input-${s.id}`}
                                type="date"
                                value={dateDraft}
                                onChange={(e) => setDateDraft(e.target.value)}
                                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingNoteId(null)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleSaveNote(s.id)}
                                className="inline-flex items-center gap-1 rounded-md bg-indigo-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Save
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
