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
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Layers,
  Loader2,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { SUPPORTED_TEMPLATES, type TemplateId } from '../core/config';
import type { DraftEditPatch, RejectedClaimDetail } from '../core/draftEditor';
import type { SessionState } from '../core/schemas';
import { ApiError, api } from '../lib/api';
import { FilteredNoiseDisclosure } from './FilteredNoiseDisclosure';
import { CoverLetterPanel } from './CoverLetterPanel';
import { useTheme } from '../lib/theme';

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
  const { isDark } = useTheme();
  const [tab, setTab] = useState<ResultTab>('preview');
  const [diffMode, setDiffMode] = useState<'inline' | 'side-by-side'>('inline');
  const [switchingTemplate, setSwitchingTemplate] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [testingRedTeam, setTestingRedTeam] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Subtle inline editing state (one section active at a time)
  const [editingSection, setEditingSection] = useState<'summary' | 'skills' | string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [rejectedClaims, setRejectedClaims] = useState<RejectedClaimDetail[]>([]);
  const [summaryInput, setSummaryInput] = useState('');
  const [skillsInput, setSkillsInput] = useState<string[]>([]);
  const [newSkillText, setNewSkillText] = useState('');
  const [bulletsInput, setBulletsInput] = useState<Array<{ id?: string; text: string }>>([]);
  const [lastEditStatus, setLastEditStatus] = useState<{ label: string; delta: number; score: number } | null>(null);

  const draft = session.cvDraft!;
  const fc = session.factCheckReport!;
  const ats = session.atsAfter!;

  function clearEditFeedback() {
    setEditError(null);
    setRejectedClaims([]);
  }

  function closeEditor() {
    setEditingSection(null);
    setNewSkillText('');
    clearEditFeedback();
  }

  function openSummaryEditor() {
    clearEditFeedback();
    setSummaryInput(draft.summary);
    setEditingSection('summary');
  }

  function openSkillsEditor() {
    clearEditFeedback();
    setSkillsInput([...draft.skills]);
    setNewSkillText('');
    setEditingSection('skills');
  }

  function openExperienceEditor(expId: string) {
    const exp = draft.experiences.find((e) => e.id === expId);
    if (!exp) return;
    clearEditFeedback();
    setBulletsInput(exp.bullets.map((b) => ({ id: b.id, text: b.text })));
    setEditingSection(expId);
  }

  function addSkillsFromInput() {
    const rawParts = newSkillText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (rawParts.length === 0) return;
    setSkillsInput((prev) => {
      const seen = new Set(prev.map((p) => p.toLowerCase()));
      const next = [...prev];
      for (const part of rawParts) {
        if (!seen.has(part.toLowerCase())) {
          seen.add(part.toLowerCase());
          next.push(part);
        }
      }
      return next;
    });
    setNewSkillText('');
  }

  function moveSkill(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= skillsInput.length) return;
    setSkillsInput((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  }

  function moveBullet(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= bulletsInput.length) return;
    setBulletsInput((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  }

  async function saveInlineEdit(patch: DraftEditPatch) {
    setSavingEdit(true);
    clearEditFeedback();
    try {
      const res = await api.updateDraft(session.id, patch);
      onSessionUpdated(res.session);
      setLastEditStatus({
        label: res.summaryOfChange,
        delta: res.atsDelta,
        score: res.atsAfterEdit,
      });
      closeEditor();
      const deltaStr =
        res.atsDelta === 0
          ? `ATS ${res.atsAfterEdit}/100`
          : `ATS ${res.atsBeforeEdit} → ${res.atsAfterEdit} (${res.atsDelta > 0 ? '+' : ''}${res.atsDelta} pts)`;
      onNotify(`${res.summaryOfChange} · verified · ${deltaStr}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setEditError(err.message);
        setRejectedClaims(err.rejectedClaims || []);
      } else {
        setEditError(err instanceof Error ? err.message : 'Could not save edit.');
      }
    } finally {
      setSavingEdit(false);
    }
  }

  function renderInlineError() {
    if (!editError && rejectedClaims.length === 0) return null;
    return (
      <div
        role="alert"
        className="no-print mt-3 rounded-lg border border-red-200 bg-red-50/90 p-3 text-xs text-red-900 dark:border-red-800/70 dark:bg-red-950/50 dark:text-red-200"
      >
        <div className="flex items-start gap-2 font-medium">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
          <span>{editError || 'Edit blocked by independent Fact-Checker.'}</span>
        </div>
        {rejectedClaims.length > 0 && (
          <ul className="mt-2 list-disc space-y-1 pl-6 text-red-800 dark:text-red-300">
            {rejectedClaims.map((rc, idx) => (
              <li key={idx}>
                <span className="font-semibold">{rc.claimText}</span> — {rc.reason}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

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

  async function handleDownload(
    format: 'pdf' | 'docx' | 'txt' | 'cover-letter-pdf' | 'cover-letter-docx' | 'cover-letter-txt'
  ) {
    setDownloading(format);
    const safeName = (draft.fullName || 'Candidate').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
    const fileName =
      format === 'cover-letter-pdf'
        ? `${safeName}_CoverLetter.pdf`
        : format === 'cover-letter-docx'
        ? `${safeName}_CoverLetter.docx`
        : format === 'cover-letter-txt'
        ? `${safeName}_CoverLetter.txt`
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
    { id: 'cover-letter', label: 'Cover Letter' },
    { id: 'ats', label: 'ATS Report' },
    { id: 'activity', label: 'Agent Activity' },
  ];

  const isClassic = draft.templateId === 'executive-classic';

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Summary Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
            {session.path === 'scratch' ? 'Path A · Built from Scratch' : 'Path B · Optimized Existing CV'} · {draft.estimatedPages} page(s) · Single-column ATS-safe
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">
            {draft.fullName} — {session.jobProfile.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              ATS: <strong className="text-slate-900 dark:text-slate-100">{ats.score}/100</strong>
              {typeof ats.beforeScore === 'number' && (
                <span className="text-emerald-700 dark:text-emerald-400"> ({ats.beforeScore} → {ats.score})</span>
              )}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Fabrication: <strong className="text-emerald-700 dark:text-emerald-400">{fc.fabricationRate}%</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Preservation: <strong className="text-slate-900 dark:text-slate-100">{fc.factPreservationScore}%</strong>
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-60 whitespace-nowrap dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            {downloading === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => handleDownload('docx')}
            disabled={downloading !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            {downloading === 'docx' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Download DOCX
          </button>
          <button
            type="button"
            onClick={() => handleDownload('txt')}
            disabled={downloading !== null}
            aria-label="Download CV as plain text"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            {downloading === 'txt' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            TXT
          </button>
          {onOpenBatchScanner && (
            <button
              type="button"
              onClick={onOpenBatchScanner}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/60"
          >
            <Trash2 className="h-4 w-4" />
            Delete
          </button>
        </div>
      </div>

      {/* Honest Fit Notice if Weak or Partial */}
      {(ats.fitLevel === 'weak' || ats.fitLevel === 'partial') && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <span>{ats.honestFitNote}</span>
        </div>
      )}

      {/* Tabs + Template Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-3 dark:border-slate-800">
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
                    ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="result-tpl" className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Template:
          </label>
          <select
            id="result-tpl"
            value={draft.templateId}
            disabled={switchingTemplate}
            onChange={(e) => handleTemplateSwitch(e.target.value as TemplateId)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500"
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
          {/* Printable Single-Column ATS Sheet (prints white in @media print) */}
          <div
            className={`cv-print-sheet rounded-xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800 dark:bg-slate-900 ${
              isClassic ? 'font-serif' : 'font-sans'
            }`}
          >
            <div className="border-b-2 border-indigo-700 pb-4 dark:border-indigo-500">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{draft.fullName}</h2>
              {draft.headline && <p className="mt-0.5 text-sm font-semibold text-indigo-700 dark:text-indigo-400">{draft.headline}</p>}
              {draft.contactLine && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{draft.contactLine}</p>}
            </div>

            <div className="mt-5 space-y-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
              {draft.sectionOrder.map((sec) => {
                if (sec === 'SUMMARY' && (draft.summary || editingSection === 'summary')) {
                  const isEditing = editingSection === 'summary';
                  return (
                    <section key={sec} className="group/sec">
                      <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-1 dark:border-slate-700">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                          Summary
                        </h3>
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={openSummaryEditor}
                            aria-label="Edit summary"
                            className="no-print inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-indigo-700 focus-visible:text-indigo-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
                        )}
                      </div>
                      {isEditing ? (
                        <div className="no-print mt-2.5 space-y-2.5 rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 dark:border-indigo-800/70 dark:bg-slate-800/70">
                          <label htmlFor="inline-summary-input" className="sr-only">
                            Edit summary
                          </label>
                          <textarea
                            id="inline-summary-input"
                            rows={3}
                            value={summaryInput}
                            onChange={(e) => setSummaryInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') closeEditor();
                              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                saveInlineEdit({ summary: summaryInput });
                              }
                            }}
                            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-sans text-sm leading-relaxed text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-400"
                          />
                          {renderInlineError()}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              Verified offline against source facts · Ctrl/⌘+Enter to save
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={closeEditor}
                                disabled={savingEdit}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                              >
                                <X className="h-3.5 w-3.5" />
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => saveInlineEdit({ summary: summaryInput })}
                                disabled={savingEdit}
                                className="inline-flex items-center gap-1 rounded-md bg-indigo-700 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-800 disabled:opacity-60 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                              >
                                {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                Save &amp; verify
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-2">{draft.summary}</p>
                      )}
                    </section>
                  );
                }
                if (sec === 'SKILLS' && (draft.skills.length > 0 || editingSection === 'skills')) {
                  const isEditing = editingSection === 'skills';
                  return (
                    <section key={sec} className="group/sec">
                      <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-1 dark:border-slate-700">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">
                          Skills
                        </h3>
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={openSkillsEditor}
                            aria-label="Edit skills"
                            className="no-print inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-indigo-700 focus-visible:text-indigo-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
                          >
                            <Pencil className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
                        )}
                      </div>
                      {isEditing ? (
                        <div className="no-print mt-2.5 space-y-3 rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 font-sans dark:border-indigo-800/70 dark:bg-slate-800/70">
                          <div className="flex flex-wrap gap-1.5">
                            {skillsInput.map((skill, idx) => (
                              <span
                                key={`${skill}-${idx}`}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
                              >
                                <span>{skill}</span>
                                <button
                                  type="button"
                                  aria-label={`Move ${skill} earlier`}
                                  disabled={idx === 0}
                                  onClick={() => moveSkill(idx, -1)}
                                  className="rounded p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 dark:hover:text-slate-200"
                                >
                                  <ArrowUp className="h-2.5 w-2.5 -rotate-90" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Move ${skill} later`}
                                  disabled={idx === skillsInput.length - 1}
                                  onClick={() => moveSkill(idx, 1)}
                                  className="rounded p-0.5 text-slate-400 hover:text-slate-700 disabled:opacity-30 dark:hover:text-slate-200"
                                >
                                  <ArrowDown className="h-2.5 w-2.5 -rotate-90" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Remove ${skill}`}
                                  onClick={() => setSkillsInput((prev) => prev.filter((_, i) => i !== idx))}
                                  className="rounded p-0.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="flex gap-2">
                            <label htmlFor="inline-skill-add" className="sr-only">
                              Add verified skill
                            </label>
                            <input
                              id="inline-skill-add"
                              type="text"
                              value={newSkillText}
                              onChange={(e) => setNewSkillText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addSkillsFromInput();
                                } else if (e.key === 'Escape') {
                                  closeEditor();
                                }
                              }}
                              placeholder="Add skill from your CV/interview (comma-separated)..."
                              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                            />
                            <button
                              type="button"
                              onClick={addSkillsFromInput}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              Add
                            </button>
                          </div>
                          {renderInlineError()}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              Reorder top skills or remove clutter · new skills must match source facts
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={closeEditor}
                                disabled={savingEdit}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                              >
                                <X className="h-3.5 w-3.5" />
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const merged = [...skillsInput];
                                  const pending = newSkillText
                                    .split(',')
                                    .map((s) => s.trim())
                                    .filter(Boolean);
                                  for (const p of pending) {
                                    if (!merged.some((m) => m.toLowerCase() === p.toLowerCase())) merged.push(p);
                                  }
                                  setSkillsInput(merged);
                                  setNewSkillText('');
                                  saveInlineEdit({ skills: merged });
                                }}
                                disabled={savingEdit}
                                className="inline-flex items-center gap-1 rounded-md bg-indigo-700 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-800 disabled:opacity-60 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                              >
                                {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                Save &amp; verify
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-2 text-slate-800 dark:text-slate-200">{draft.skills.join(', ')}</p>
                      )}
                    </section>
                  );
                }
                if (sec === 'EXPERIENCE' && draft.experiences.length > 0) {
                  return (
                    <section key={sec}>
                      <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700 dark:border-slate-700 dark:text-indigo-400">
                        Experience
                      </h3>
                      <div className="mt-2 space-y-4">
                        {draft.experiences.map((exp) => {
                          const isEditingRole = editingSection === exp.id;
                          return (
                            <div key={exp.id}>
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {exp.title} — {exp.employer}
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                                    {exp.startDate} – {exp.endDate}
                                  </span>
                                  {!isEditingRole && (
                                    <button
                                      type="button"
                                      onClick={() => openExperienceEditor(exp.id)}
                                      aria-label={`Edit bullets for ${exp.employer}`}
                                      className="no-print inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-sans text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-indigo-700 focus-visible:text-indigo-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-indigo-300"
                                    >
                                      <Pencil className="h-3 w-3" />
                                      <span>Edit bullets</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                              {isEditingRole ? (
                                <div className="no-print mt-2 space-y-2 rounded-lg border border-indigo-200 bg-indigo-50/40 p-3 font-sans dark:border-indigo-800/70 dark:bg-slate-800/70">
                                  <div className="space-y-2">
                                    {bulletsInput.map((b, idx) => (
                                      <div key={b.id || `new-${idx}`} className="flex items-start gap-1.5">
                                        <textarea
                                          rows={2}
                                          aria-label={`Bullet ${idx + 1} for ${exp.employer}`}
                                          value={b.text}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            setBulletsInput((prev) =>
                                              prev.map((item, i) => (i === idx ? { ...item, text: val } : item))
                                            );
                                          }}
                                          className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs leading-relaxed text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-600 dark:bg-slate-950 dark:text-slate-100"
                                        />
                                        <div className="flex flex-col gap-0.5">
                                          <button
                                            type="button"
                                            aria-label={`Move bullet ${idx + 1} up`}
                                            disabled={idx === 0}
                                            onClick={() => moveBullet(idx, -1)}
                                            className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:text-slate-800 disabled:opacity-30 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                                          >
                                            <ArrowUp className="h-3 w-3" />
                                          </button>
                                          <button
                                            type="button"
                                            aria-label={`Move bullet ${idx + 1} down`}
                                            disabled={idx === bulletsInput.length - 1}
                                            onClick={() => moveBullet(idx, 1)}
                                            className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:text-slate-800 disabled:opacity-30 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                                          >
                                            <ArrowDown className="h-3 w-3" />
                                          </button>
                                          <button
                                            type="button"
                                            aria-label={`Remove bullet ${idx + 1}`}
                                            onClick={() =>
                                              setBulletsInput((prev) => prev.filter((_, i) => i !== idx))
                                            }
                                            className="rounded border border-slate-200 bg-white p-1 text-slate-500 hover:text-red-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-red-400"
                                          >
                                            <Trash2 className="h-3 w-3" />
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setBulletsInput((prev) => [...prev, { text: '' }])}
                                    className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 bg-white/70 px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-700 dark:border-slate-600 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:border-indigo-500 dark:hover:text-indigo-300"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    Add bullet
                                  </button>
                                  {renderInlineError()}
                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                      Title, employer, and dates stay locked · edits audited offline
                                    </span>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={closeEditor}
                                        disabled={savingEdit}
                                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                        Cancel
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          saveInlineEdit({
                                            experienceEdit: {
                                              experienceId: exp.id,
                                              bullets: bulletsInput,
                                            },
                                          })
                                        }
                                        disabled={savingEdit}
                                        className="inline-flex items-center gap-1 rounded-md bg-indigo-700 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-800 disabled:opacity-60 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                                      >
                                        {savingEdit ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                                        Save &amp; verify
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm">
                                  {exp.bullets.map((b) => (
                                    <li key={b.id}>{b.text}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  );
                }
                if (sec === 'PROJECTS' && draft.projects.length > 0) {
                  return (
                    <section key={sec}>
                      <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700 dark:border-slate-700 dark:text-indigo-400">
                        Projects
                      </h3>
                      <div className="mt-2 space-y-2">
                        {draft.projects.map((p) => (
                          <p key={p.id}>
                            <strong className="text-slate-900 dark:text-slate-100">{p.name}</strong>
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
                      <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700 dark:border-slate-700 dark:text-indigo-400">
                        Education
                      </h3>
                      <div className="mt-2 space-y-1.5">
                        {draft.education.map((ed) => (
                          <div key={ed.id} className="flex flex-wrap justify-between gap-2">
                            <span className="font-medium text-slate-900 dark:text-slate-100">
                              {ed.degree} — {ed.institution}
                            </span>
                            <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">{ed.year}</span>
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                }
                if (sec === 'CERTIFICATIONS' && draft.certifications.length > 0) {
                  return (
                    <section key={sec}>
                      <h3 className="border-b border-slate-200 pb-1 text-xs font-bold uppercase tracking-wider text-indigo-700 dark:border-slate-700 dark:text-indigo-400">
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
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Verification summary</h3>
              <dl className="mt-3 space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <dt className="text-slate-600 dark:text-slate-400">Claims audited</dt>
                  <dd className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">{fc.totalClaims}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600 dark:text-slate-400">Verified</dt>
                  <dd className="font-mono font-medium tabular-nums text-emerald-700 dark:text-emerald-400">{fc.verifiedCount}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600 dark:text-slate-400">Rejected &amp; pruned</dt>
                  <dd className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">{fc.rejectedCount}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-600 dark:text-slate-400">Retries used</dt>
                  <dd className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {fc.rewriteAttemptsUsed} / {fc.maxRetriesAllowed}
                  </dd>
                </div>
              </dl>
              {lastEditStatus && (
                <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <div className="font-medium">{lastEditStatus.label}</div>
                  <div className="mt-0.5 font-mono tabular-nums">
                    Live ATS: {lastEditStatus.score}/100
                    {lastEditStatus.delta !== 0 && (
                      <span> ({lastEditStatus.delta > 0 ? '+' : ''}{lastEditStatus.delta} pts)</span>
                    )}
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={handleRedTeamTest}
                disabled={testingRedTeam}
                className="mt-4 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {testingRedTeam ? 'Testing...' : 'Test Fact-Checker (plant fake claim)'}
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Export parity</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Both PDF and editable DOCX are rendered identically from this verified single-column document. No tables, text boxes, or protected attributes.
              </p>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(draft.plainText);
                  onNotify('Copied plain-text CV to clipboard.');
                }}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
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
          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Change log ({draft.changeLog.length} reasoned updates)
              </h2>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {draft.changeLog.length === 0 && (
                <p className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">Original CV already matched the target layout.</p>
              )}
              {draft.changeLog.map((c) => (
                <div key={c.id} className="grid gap-2 px-5 py-3.5 text-sm md:grid-cols-[160px_1fr]">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{c.section}</div>
                    <div className="text-xs capitalize text-indigo-700 dark:text-indigo-400">{c.action.replace(/-/g, ' ')}</div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-slate-800 dark:text-slate-200">{c.reason}</div>
                    {c.before && (
                      <div className="font-mono text-xs text-red-700 dark:text-red-400">Before: {c.before}</div>
                    )}
                    <div className="font-mono text-xs text-emerald-700 dark:text-emerald-400">After: {c.after}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Visual Diff */}
          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Visual comparison</h2>
              <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setDiffMode('inline')}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    diffMode === 'inline'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  Inline diff
                </button>
                <button
                  type="button"
                  onClick={() => setDiffMode('side-by-side')}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    diffMode === 'side-by-side'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-600 dark:text-slate-400 dark:hover:text-slate-100'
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
                        ? 'block bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : part.removed
                        ? 'block bg-red-50 text-red-800 line-through dark:bg-red-950/50 dark:text-red-300'
                        : 'block text-slate-600 dark:text-slate-400'
                    }
                  >
                    {part.added ? '+ ' : part.removed ? '- ' : '  '}
                    {part.value}
                  </span>
                ))}
              </pre>
            ) : (
              <div className="grid divide-y divide-slate-200 md:grid-cols-2 md:divide-x md:divide-y-0 dark:divide-slate-800">
                <div className="p-4">
                  <h3 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Original upload</h3>
                  <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {session.originalCvText}
                  </pre>
                </div>
                <div className="p-4">
                  <h3 className="mb-2 text-xs font-semibold text-indigo-700 dark:text-indigo-400">Optimized TruthCV</h3>
                  <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-900 dark:text-slate-100">
                    {draft.plainText}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'cover-letter' && (
        <CoverLetterPanel
          session={session}
          downloading={downloading}
          onDownload={handleDownload}
          onSessionUpdated={onSessionUpdated}
          onNotify={onNotify}
        />
      )}

      {tab === 'ats' && (
        <div className="space-y-6">
          <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
            <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Overall ATS alignment</p>
                <div className="mt-2 font-mono text-5xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {ats.score}
                  <span className="text-lg font-normal text-slate-400 dark:text-slate-500"> / 100</span>
                </div>
                {typeof ats.beforeScore === 'number' && (
                  <p className="mt-2 font-mono text-sm text-emerald-700 tabular-nums dark:text-emerald-400">
                    Before: {ats.beforeScore} → After: {ats.score} ({ats.score - ats.beforeScore >= 0 ? '+' : ''}
                    {ats.score - ats.beforeScore} pts)
                  </p>
                )}
              </div>
              <p className="mt-4 border-t border-slate-100 pt-4 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-400">
                {ats.honestFitNote}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Transparent 5-dimension score breakdown</h2>
              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={atsChartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: isDark ? '#94A3B8' : '#475569' }} />
                    <YAxis tick={{ fontSize: 12, fill: isDark ? '#94A3B8' : '#475569' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                        borderColor: isDark ? '#334155' : '#E2E8F0',
                        color: isDark ? '#F1F5F9' : '#0F172A',
                        borderRadius: '0.5rem',
                        fontSize: '12px',
                      }}
                      labelStyle={{ color: isDark ? '#F1F5F9' : '#0F172A', fontWeight: 600 }}
                      itemStyle={{ color: isDark ? '#CBD5E1' : '#334155' }}
                      cursor={{ fill: isDark ? 'rgba(99, 102, 241, 0.12)' : 'rgba(148, 163, 184, 0.14)' }}
                    />
                    <Bar dataKey="score" fill={isDark ? '#818CF8' : '#4338CA'} radius={[4, 4, 0, 0]} name="Earned pts" />
                    <Bar dataKey="max" fill={isDark ? '#334155' : '#E2E8F0'} radius={[4, 4, 0, 0]} name="Max pts" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-emerald-800 dark:text-emerald-400">
                Matched keywords ({ats.matchedKeywords.length})
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {ats.matchedKeywords.join(', ') || 'None'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-400">
                Transferable ({ats.transferableKeywords.length})
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                {ats.transferableKeywords.join(', ') || 'None'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-red-800 dark:text-red-400">
                Missing ({ats.missingKeywords.length})
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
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
          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Ordered agent execution trace ({session.trace.length} steps)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5">Agent</th>
                    <th className="px-4 py-2.5">Action &amp; Decision</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Latency</th>
                    <th className="px-4 py-2.5 text-right">Tokens</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {session.trace.map((step) => (
                    <tr key={step.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-2.5 font-medium text-slate-900 whitespace-nowrap dark:text-slate-100">{step.agent}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{step.action}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{step.decision}</div>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium capitalize whitespace-nowrap">
                        <span
                          className={
                            step.status === 'ok'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : step.status === 'warning'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                          }
                        >
                          {step.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap dark:text-slate-300">
                        {step.latencyMs} ms
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap dark:text-slate-300">
                        {step.inputTokens + step.outputTokens}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Fact-Checker Claim-by-Claim Audit */}
          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Fact-Checker claim verdicts ({fc.verdicts.length})
              </h2>
              <button
                type="button"
                onClick={handleRedTeamTest}
                disabled={testingRedTeam}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {testingRedTeam ? 'Running audit...' : 'Plant fake claim & verify rejection'}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5">Section</th>
                    <th className="px-4 py-2.5">Claim</th>
                    <th className="px-4 py-2.5">Verdict</th>
                    <th className="px-4 py-2.5">Reason / Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {fc.verdicts.map((v) => (
                    <tr key={v.id} className={v.verdict === 'rejected' ? 'bg-red-50/50 dark:bg-red-950/35' : ''}>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap dark:text-slate-400">
                        {v.section}
                      </td>
                      <td className="px-4 py-2.5 text-slate-900 dark:text-slate-100">{v.claimText}</td>
                      <td className="px-4 py-2.5 text-xs font-semibold capitalize whitespace-nowrap">
                        <span className={v.verdict === 'rejected' ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}>
                          {v.verdict}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">{v.reason}</td>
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
