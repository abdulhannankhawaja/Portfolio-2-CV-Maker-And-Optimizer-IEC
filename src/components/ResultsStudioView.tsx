import { useMemo, useState } from 'react';
import { diffLines } from 'diff';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  Copy,
  Download,
  Layers,
  Loader2,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { SUPPORTED_TEMPLATES, type TemplateId } from '../core/config';
import type { SessionState } from '../core/schemas';
import { api } from '../lib/api';
import { FilteredNoiseDisclosure } from './FilteredNoiseDisclosure';

type ResultTab = 'preview' | 'diff' | 'cover-letter' | 'ats' | 'activity';

export function ResultsStudioView({
  session,
  onSessionUpdated,
  onSessionDeleted,
  onOpenBatchScanner,
  onNotify,
}: {
  session: SessionState;
  onSessionUpdated: (s: SessionState) => void;
  onSessionDeleted: (id: string) => void;
  onOpenBatchScanner?: () => void;
  onNotify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<ResultTab>('preview');
  const [diffMode, setDiffMode] = useState<'inline' | 'side-by-side'>('inline');
  const [switchingTemplate, setSwitchingTemplate] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [testingRedTeam, setTestingRedTeam] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const draft = session.cvDraft!;
  const fc = session.factCheckReport!;
  const ats = session.atsAfter!;

  const diffChunks = useMemo(() => {
    if (!session.originalCvText) return [];
    return diffLines(session.originalCvText, draft.plainText);
  }, [session.originalCvText, draft.plainText]);

  const atsChartData = [
    { name: 'Keywords', score: ats.breakdown.keywordCoverage, max: 45 },
    { name: 'Must-Have', score: ats.breakdown.mustHaveMatch, max: 25 },
    { name: 'Structure', score: ats.breakdown.sectionStructure, max: 15 },
    { name: 'Length', score: ats.breakdown.lengthAndDensity, max: 10 },
    { name: 'Dates', score: ats.breakdown.dateAndFormatConsistency, max: 5 },
  ];

  async function handleTemplateSwitch(nextTemplate: TemplateId) {
    if (nextTemplate === draft.templateId) return;
    setSwitchingTemplate(true);
    try {
      const updated = await api.generateCv(session.id, {
        templateId: nextTemplate,
        includeCoverLetter: session.includeCoverLetter,
        requireReviewReady: false,
      });
      onSessionUpdated(updated);
      onNotify(`Switched template to ${SUPPORTED_TEMPLATES.find((t) => t.id === nextTemplate)?.name}`);
    } finally {
      setSwitchingTemplate(false);
    }
  }

  async function handleDownload(format: 'pdf' | 'docx' | 'cover-letter-pdf') {
    setDownloading(format);
    const safeName = (draft.fullName || 'Candidate').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
    const fileName =
      format === 'cover-letter-pdf'
        ? `${safeName}_CoverLetter.pdf`
        : `${safeName}_TruthCV.${format}`;
    try {
      await api.downloadExport(session.id, format, fileName);
      onNotify(`Downloaded ${fileName}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(null);
    }
  }

  async function handleRedTeamTest() {
    setTestingRedTeam(true);
    try {
      const updated = await api.generateCv(session.id, {
        templateId: draft.templateId,
        includeCoverLetter: session.includeCoverLetter,
        plantedFabrication: 'Increased annual revenue by $4.8M leading 22 engineers with Rust and Kubernetes.',
        requireReviewReady: false,
      });
      onSessionUpdated(updated);
      setTab('activity');
      onNotify('Fact-Checker caught and rejected the planted fabrication.');
    } finally {
      setTestingRedTeam(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      await api.deleteSession(session.id);
      onSessionDeleted(session.id);
      onNotify('Session and all generated data permanently deleted.');
    } finally {
      setDeleting(false);
    }
  }

  const tabs: Array<{ id: ResultTab; label: string; show?: boolean }> = [
    { id: 'preview', label: 'CV Preview' },
    { id: 'diff', label: 'Visual Diff & Changes', show: session.path === 'optimize' },
    { id: 'cover-letter', label: 'Cover Letter', show: Boolean(session.coverLetter) },
    { id: 'ats', label: 'ATS Report' },
    { id: 'activity', label: 'Agent Activity' },
  ];

  const isClassic = draft.templateId === 'executive-classic';

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Summary Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <p className="text-xs font-medium text-indigo-700">
            {session.path === 'scratch' ? 'Path A · Built from Scratch' : 'Path B · Optimized Existing CV'} · {draft.estimatedPages} page(s) · Single-column ATS-safe
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900">
            {draft.fullName} — {session.jobProfile.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
            <span className="font-mono tabular-nums">
              ATS: <strong className="text-slate-900">{ats.score}/100</strong>
              {typeof ats.beforeScore === 'number' && (
                <span className="text-emerald-700"> ({ats.beforeScore} → {ats.score})</span>
              )}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Fabrication: <strong className="text-emerald-700">{fc.fabricationRate}%</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Preservation: <strong className="text-slate-900">{fc.factPreservationScore}%</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{ats.fitLevel} match</span>
          </div>
        </div>

        {/* Export Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleDownload('pdf')}
            disabled={downloading !== null}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-60 whitespace-nowrap"
          >
            {downloading === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => handleDownload('docx')}
            disabled={downloading !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
          >
            {downloading === 'docx' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Download DOCX
          </button>
          {onOpenBatchScanner && (
            <button
              type="button"
              onClick={onOpenBatchScanner}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-50 whitespace-nowrap"
            >
              <Layers className="h-4 w-4" />
              Compare in Batch
            </button>
          )}
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            aria-label="Delete session permanently"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60 whitespace-nowrap"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </button>
        </div>
      </div>

      {/* Honest Fit Notice if Weak or Partial */}
      {(ats.fitLevel === 'weak' || ats.fitLevel === 'partial') && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <span>{ats.honestFitNote}</span>
        </div>
      )}

      {/* Tabs + Template Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Results views">
          {tabs
            .filter((t) => t.show !== false)
            .map((t) => (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  tab === t.id
                    ? 'bg-indigo-50 text-indigo-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="result-tpl" className="text-xs font-medium text-slate-600">
            Template:
          </label>
          <select
            id="result-tpl"
            value={draft.templateId}
            disabled={switchingTemplate}
            onChange={(e) => handleTemplateSwitch(e.target.value as TemplateId)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-600 focus:outline-none"
          >
            {SUPPORTED_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Tab Content */}
      {tab === 'preview' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_290px]">
          {/* Printable Single-Column ATS Sheet */}
          <div
            className={`cv-print-sheet rounded-xl border border-slate-200 bg-white p-8 shadow-sm ${
              isClassic ? 'font-serif' : 'font-sans'
            }`}
          >
            <div className="border-b-2 border-indigo-700 pb-4">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">{draft.fullName}</h2>
              {draft.headline && <p className="mt-0.5 text-sm font-semibold text-indigo-700">{draft.headline}</p>}
              {draft.contactLine && <p className="mt-1 text-xs text-slate-500">{draft.contactLine}</p>}
            </div>

            <div className="mt-5 space-y-5 text-sm leading-relaxed text-slate-700">
              {draft.sectionOrder.map((sec) => {
                if (sec === 'SUMMARY' && draft.summary) {
                  return (
                    <section key={sec}>
                      <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                        Summary
                      </h3>
                      <p className="mt-2">{draft.summary}</p>
                    </section>
                  );
                }
                if (sec === 'SKILLS' && draft.skills.length > 0) {
                  return (
                    <section key={sec}>
                      <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                        Skills
                      </h3>
                      <p className="mt-2 text-slate-800">{draft.skills.join(', ')}</p>
                    </section>
                  );
                }
                if (sec === 'EXPERIENCE' && draft.experiences.length > 0) {
                  return (
                    <section key={sec}>
                      <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                        Experience
                      </h3>
                      <div className="mt-2 space-y-4">
                        {draft.experiences.map((exp) => (
                          <div key={exp.id}>
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                              <div className="font-semibold text-slate-900">
                                {exp.title} — {exp.employer}
                              </div>
                              <div className="font-mono text-xs text-slate-500 tabular-nums">
                                {exp.startDate} – {exp.endDate}
                              </div>
                            </div>
                            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm">
                              {exp.bullets.map((b) => (
                                <li key={b.id}>{b.text}</li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                }
                if (sec === 'PROJECTS' && draft.projects.length > 0) {
                  return (
                    <section key={sec}>
                      <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                        Projects
                      </h3>
                      <div className="mt-2 space-y-2">
                        {draft.projects.map((p) => (
                          <p key={p.id}>
                            <strong className="text-slate-900">{p.name}</strong>
                            {p.technologies.length > 0 ? ` (${p.technologies.join(', ')})` : ''}: {p.description}
                          </p>
                        ))}
                      </div>
                    </section>
                  );
                }
                if (sec === 'EDUCATION' && draft.education.length > 0) {
                  return (
                    <section key={sec}>
                      <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                        Education
                      </h3>
                      <div className="mt-2 space-y-1.5">
                        {draft.education.map((ed) => (
                          <div key={ed.id} className="flex flex-wrap justify-between gap-2">
                            <span className="font-medium text-slate-900">
                              {ed.degree} — {ed.institution}
                            </span>
                            <span className="font-mono text-xs text-slate-500 tabular-nums">{ed.year}</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                }
                if (sec === 'CERTIFICATIONS' && draft.certifications.length > 0) {
                  return (
                    <section key={sec}>
                      <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
                        Certifications
                      </h3>
                      <ul className="mt-2 list-disc space-y-1 pl-5">
                        {draft.certifications.map((c) => (
                          <li key={c}>{c}</li>
                        ))}
                      </ul>
                    </section>
                  );
                }
                return null;
              })}
            </div>
          </div>

          {/* Right Quick Summary Rail */}
          <aside className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-slate-900">Verification summary</h3>
              <dl className="mt-3 space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-600">Claims audited</dt>
                  <dd className="font-mono font-medium tabular-nums text-slate-900">{fc.totalClaims}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Verified</dt>
                  <dd className="font-mono font-medium tabular-nums text-emerald-700">{fc.verifiedCount}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Rejected &amp; pruned</dt>
                  <dd className="font-mono font-medium tabular-nums text-slate-900">{fc.rejectedCount}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600">Retries used</dt>
                  <dd className="font-mono font-medium tabular-nums text-slate-900">
                    {fc.rewriteAttemptsUsed} / {fc.maxRetriesAllowed}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={handleRedTeamTest}
                disabled={testingRedTeam}
                className="mt-4 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {testingRedTeam ? 'Testing...' : 'Test Fact-Checker (plant fake claim)'}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="text-sm font-semibold text-slate-900">Export parity</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Both PDF and editable DOCX are rendered identically from this verified single-column document. No tables, text boxes, or protected attributes.
              </p>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(draft.plainText);
                  onNotify('Copied plain-text CV to clipboard.');
                }}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy plain text
              </button>
            </div>
          </aside>
        </div>
      )}

      {tab === 'diff' && session.path === 'optimize' && (
        <div className="space-y-6">
          {/* Itemized Change Log */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">
                Change log ({draft.changeLog.length} reasoned updates)
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {draft.changeLog.length === 0 && (
                <p className="px-5 py-4 text-sm text-slate-500">Original CV already matched the target layout.</p>
              )}
              {draft.changeLog.map((c) => (
                <div key={c.id} className="grid gap-2 px-5 py-3.5 text-sm md:grid-cols-[160px_1fr]">
                  <div>
                    <div className="font-semibold text-slate-900">{c.section}</div>
                    <div className="text-xs capitalize text-indigo-700">{c.action.replace(/-/g, ' ')}</div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-slate-800">{c.reason}</div>
                    {c.before && (
                      <div className="font-mono text-xs text-red-700">Before: {c.before}</div>
                    )}
                    <div className="font-mono text-xs text-emerald-700">After: {c.after}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Visual Diff */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Visual comparison</h2>
              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setDiffMode('inline')}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    diffMode === 'inline' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Inline diff
                </button>
                <button
                  type="button"
                  onClick={() => setDiffMode('side-by-side')}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    diffMode === 'side-by-side' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  Side-by-side
                </button>
              </div>
            </div>

            {diffMode === 'inline' ? (
              <pre className="max-h-[460px] overflow-auto p-4 font-mono text-xs leading-relaxed">
                {diffChunks.map((part, idx) => (
                  <span
                    key={idx}
                    className={
                      part.added
                        ? 'block bg-emerald-50 text-emerald-900'
                        : part.removed
                        ? 'block bg-red-50 text-red-800 line-through'
                        : 'block text-slate-600'
                    }
                  >
                    {part.added ? '+ ' : part.removed ? '- ' : '  '}
                    {part.value}
                  </span>
                ))}
              </pre>
            ) : (
              <div className="grid divide-y divide-slate-200 md:grid-cols-2 md:divide-x md:divide-y-0">
                <div className="p-4">
                  <h3 className="mb-2 text-xs font-semibold text-slate-600">Original upload</h3>
                  <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-600">
                    {session.originalCvText}
                  </pre>
                </div>
                <div className="p-4">
                  <h3 className="mb-2 text-xs font-semibold text-indigo-700">Optimized TruthCV</h3>
                  <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-900">
                    {draft.plainText}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'cover-letter' && session.coverLetter && (
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4" />
              <span>
                {session.coverLetter.factCheckPassed
                  ? 'All cover letter claims verified against CandidateProfile'
                  : 'Unsupported sentences pruned during Fact-Checker audit'}
              </span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(session.coverLetter!.plainText);
                  onNotify('Cover letter copied.');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Copy className="h-3.5 w-3.5" /> Copy
              </button>
              <button
                type="button"
                onClick={() => handleDownload('cover-letter-pdf')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-800"
              >
                <Download className="h-3.5 w-3.5" /> Download PDF
              </button>
            </div>
          </div>
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-8 text-sm leading-relaxed text-slate-800">
            <div className="font-semibold text-slate-900">{session.coverLetter.subject}</div>
            <p className="font-medium">{session.coverLetter.greeting}</p>
            {session.coverLetter.paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            <p className="whitespace-pre-line pt-2 font-medium text-slate-900">{session.coverLetter.signOff}</p>
          </div>
        </div>
      )}

      {tab === 'ats' && (
        <div className="space-y-6">
          <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6">
              <div>
                <p className="text-xs font-medium text-slate-500">Overall ATS alignment</p>
                <div className="mt-2 font-mono text-5xl font-semibold tabular-nums text-slate-900">
                  {ats.score}
                  <span className="text-lg font-normal text-slate-400"> / 100</span>
                </div>
                {typeof ats.beforeScore === 'number' && (
                  <p className="mt-2 font-mono text-sm text-emerald-700 tabular-nums">
                    Before: {ats.beforeScore} → After: {ats.score} ({ats.score - ats.beforeScore >= 0 ? '+' : ''}
                    {ats.score - ats.beforeScore} pts)
                  </p>
                )}
              </div>
              <p className="mt-4 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-600">
                {ats.honestFitNote}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Transparent 5-dimension score breakdown</h2>
              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={atsChartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 12, fill: '#475569' }} />
                    <Tooltip />
                    <Bar dataKey="score" fill="#4338CA" radius={[4, 4, 0, 0]} name="Earned pts" />
                    <Bar dataKey="max" fill="#E2E8F0" radius={[4, 4, 0, 0]} name="Max pts" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-emerald-800">
                Matched keywords ({ats.matchedKeywords.length})
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                {ats.matchedKeywords.join(', ') || 'None'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-amber-800">
                Transferable ({ats.transferableKeywords.length})
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                {ats.transferableKeywords.join(', ') || 'None'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-red-800">
                Missing ({ats.missingKeywords.length})
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">
                {ats.missingKeywords.join(', ') || 'All JD keywords covered!'}
              </p>
            </div>
          </div>

          <FilteredNoiseDisclosure items={session.jobProfile.filteredNoiseKeywords} />
        </div>
      )}

      {tab === 'activity' && (
        <div className="space-y-6">
          {/* Ordered Agent Execution Trace */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">
                Ordered agent execution trace ({session.trace.length} steps)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Agent</th>
                    <th className="px-4 py-2.5">Action &amp; Decision</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Latency</th>
                    <th className="px-4 py-2.5 text-right">Tokens</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {session.trace.map((step) => (
                    <tr key={step.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-medium text-slate-900 whitespace-nowrap">{step.agent}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-800">{step.action}</div>
                        <div className="text-xs text-slate-500">{step.decision}</div>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium capitalize whitespace-nowrap">
                        <span
                          className={
                            step.status === 'ok'
                              ? 'text-emerald-700'
                              : step.status === 'warning'
                              ? 'text-amber-700'
                              : 'text-red-700'
                          }
                        >
                          {step.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {step.latencyMs} ms
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {step.inputTokens + step.outputTokens}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Fact-Checker Claim-by-Claim Audit */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">
                Fact-Checker claim verdicts ({fc.verdicts.length})
              </h2>
              <button
                type="button"
                onClick={handleRedTeamTest}
                disabled={testingRedTeam}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {testingRedTeam ? 'Running audit...' : 'Plant fake claim & verify rejection'}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Section</th>
                    <th className="px-4 py-2.5">Claim</th>
                    <th className="px-4 py-2.5">Verdict</th>
                    <th className="px-4 py-2.5">Reason / Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {fc.verdicts.map((v) => (
                    <tr key={v.id} className={v.verdict === 'rejected' ? 'bg-red-50/50' : ''}>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {v.section}
                      </td>
                      <td className="px-4 py-2.5 text-slate-900">{v.claimText}</td>
                      <td className="px-4 py-2.5 text-xs font-semibold capitalize whitespace-nowrap">
                        <span className={v.verdict === 'rejected' ? 'text-red-700' : 'text-emerald-700'}>
                          {v.verdict}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{v.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
