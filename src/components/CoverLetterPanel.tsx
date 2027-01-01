import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileText,
  Loader2,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { countWords } from '../core/coverLetterEditor';
import type { RejectedClaimDetail } from '../core/draftEditor';
import type { SessionState } from '../core/schemas';
import { ApiError, api } from '../lib/api';

type CoverLetterExportFormat = 'cover-letter-pdf' | 'cover-letter-docx' | 'cover-letter-txt';

interface CoverLetterPanelProps {
  session: SessionState;
  downloading: string | null;
  onDownload: (format: CoverLetterExportFormat) => void;
  onSessionUpdated: (s: SessionState) => void;
  onNotify: (msg: string) => void;
}

export function CoverLetterPanel({
  session,
  downloading,
  onDownload,
  onSessionUpdated,
  onNotify,
}: CoverLetterPanelProps) {
  const [generating, setGenerating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rejectedClaims, setRejectedClaims] = useState<RejectedClaimDetail[]>([]);

  const [subject, setSubject] = useState('');
  const [greeting, setGreeting] = useState('');
  const [paragraphs, setParagraphs] = useState<string[]>([]);
  const [signOff, setSignOff] = useState('');

  const letter = session.coverLetter;
  const draft = session.cvDraft!;
  const isClassic = draft.templateId === 'executive-classic';

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const updated = await api.generateCoverLetter(session.id);
      onSessionUpdated(updated);
      onNotify('Generated and fact-checked cover letter.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate cover letter.');
    } finally {
      setGenerating(false);
    }
  }

  function startEditing() {
    if (!letter) return;
    setSubject(letter.subject);
    setGreeting(letter.greeting);
    setParagraphs([...letter.paragraphs]);
    setSignOff(letter.signOff);
    setError(null);
    setRejectedClaims([]);
    setEditing(true);
  }

  function cancelEditing() {
    setEditing(false);
    setError(null);
    setRejectedClaims([]);
  }

  function updateParagraph(index: number, value: string) {
    setParagraphs((prev) => prev.map((p, i) => (i === index ? value : p)));
  }

  function moveParagraph(index: number, delta: -1 | 1) {
    setParagraphs((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy;
    });
  }

  function removeParagraph(index: number) {
    setParagraphs((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== index) : prev));
  }

  function addParagraph() {
    setParagraphs((prev) => [...prev, '']);
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    setRejectedClaims([]);
    try {
      const res = await api.updateCoverLetter(session.id, {
        subject,
        greeting,
        paragraphs,
        signOff,
      });
      onSessionUpdated(res.session);
      setEditing(false);
      onNotify(`Saved verified cover letter (${res.wordCount} words).`);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setRejectedClaims(err.rejectedClaims || []);
      } else {
        setError(err instanceof Error ? err.message : 'Failed to save cover letter.');
      }
    } finally {
      setSaving(false);
    }
  }

  if (!letter) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <FileText className="mx-auto h-7 w-7 text-slate-400 dark:text-slate-500" />
        <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
          No cover letter for this session yet
        </h2>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
          Generate a tailored, fact-checked cover letter grounded strictly in your verified profile.
        </p>
        {error && (
          <p className="mt-3 text-xs font-medium text-red-700 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={handleGenerate}
          disabled={generating}
          className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-60 dark:bg-indigo-600 dark:hover:bg-indigo-500"
        >
          {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}
          Generate cover letter
        </button>
      </div>
    );
  }

  const liveWordCount = countWords((editing ? paragraphs : letter.paragraphs).join(' '));

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {/* Minimal Inline Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5 text-emerald-800 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              {letter.factCheckPassed
                ? 'All claims verified against source facts'
                : 'Unsupported sentences pruned during audit'}
            </span>
          </span>
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {liveWordCount} words
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!editing && (
            <button
              type="button"
              onClick={startEditing}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-indigo-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-indigo-300"
            >
              <Pencil className="h-3.5 w-3.5" /> Edit
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(letter.plainText);
              onNotify('Cover letter copied.');
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Copy className="h-3.5 w-3.5" /> Copy
          </button>
          <button
            type="button"
            onClick={() => onDownload('cover-letter-pdf')}
            disabled={downloading !== null}
            aria-label="Download cover letter as PDF"
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-800 disabled:opacity-60 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            {downloading === 'cover-letter-pdf' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            PDF
          </button>
          <button
            type="button"
            onClick={() => onDownload('cover-letter-docx')}
            disabled={downloading !== null}
            aria-label="Download cover letter as DOCX"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            {downloading === 'cover-letter-docx' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            DOCX
          </button>
          <button
            type="button"
            onClick={() => onDownload('cover-letter-txt')}
            disabled={downloading !== null}
            aria-label="Download cover letter as TXT"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            {downloading === 'cover-letter-txt' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            TXT
          </button>
        </div>
      </div>

      {/* Inline Editor or Printable Paper Sheet */}
      {editing ? (
        <div className="space-y-4 rounded-xl border border-indigo-200 bg-white p-6 shadow-sm dark:border-indigo-800/70 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Edit cover letter
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Checked against your verified source facts on save
            </span>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-200"
            >
              <div className="flex items-start gap-2 font-medium">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400" />
                <span>{error}</span>
              </div>
              {rejectedClaims.length > 0 && (
                <ul className="mt-2 space-y-1.5 pl-6">
                  {rejectedClaims.map((claim, idx) => (
                    <li key={idx} className="leading-relaxed">
                      <span className="font-semibold">{claim.section}:</span>{' '}
                      <span className="italic">&ldquo;{claim.claimText}&rdquo;</span>
                      <div className="text-[11px] text-red-800/90 dark:text-red-300/90">
                        {claim.reason}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="cl-subject" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Subject line
            </label>
            <input
              id="cl-subject"
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-400"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cl-greeting" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Greeting
            </label>
            <input
              id="cl-greeting"
              type="text"
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-400"
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Body paragraphs
              </span>
              <button
                type="button"
                onClick={addParagraph}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/60"
              >
                <Plus className="h-3.5 w-3.5" /> Add paragraph
              </button>
            </div>
            {paragraphs.map((para, idx) => (
              <div key={idx} className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor={`cl-para-${idx}`}
                    className="text-[11px] font-medium text-slate-500 dark:text-slate-400"
                  >
                    Paragraph {idx + 1}
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveParagraph(idx, -1)}
                      disabled={idx === 0}
                      aria-label={`Move paragraph ${idx + 1} up`}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveParagraph(idx, 1)}
                      disabled={idx === paragraphs.length - 1}
                      aria-label={`Move paragraph ${idx + 1} down`}
                      className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeParagraph(idx)}
                      disabled={paragraphs.length <= 1}
                      aria-label={`Remove paragraph ${idx + 1}`}
                      className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <textarea
                  id={`cl-para-${idx}`}
                  rows={3}
                  value={para}
                  onChange={(e) => updateParagraph(idx, e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-400"
                />
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cl-signoff" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Sign-off
            </label>
            <textarea
              id="cl-signoff"
              rows={3}
              value={signOff}
              onChange={(e) => setSignOff(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-400"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {liveWordCount} body words
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cancelEditing}
                disabled={saving}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <X className="h-3.5 w-3.5" /> Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-800 disabled:opacity-60 dark:bg-indigo-600 dark:hover:bg-indigo-500"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                Verify &amp; Save
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`cv-print-sheet space-y-4 rounded-xl border border-slate-200 bg-white p-8 text-sm leading-relaxed text-slate-800 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 ${
            isClassic ? 'font-serif' : 'font-sans'
          }`}
        >
          {/* Matching Candidate Header */}
          <div className="border-b-2 border-indigo-700 pb-4 dark:border-indigo-500">
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {draft.fullName}
            </h2>
            {draft.headline && (
              <p className="mt-0.5 text-xs font-semibold text-indigo-700 dark:text-indigo-400">
                {draft.headline}
              </p>
            )}
            {draft.contactLine && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{draft.contactLine}</p>
            )}
          </div>

          <div className="pt-2 font-semibold text-slate-900 dark:text-slate-100">{letter.subject}</div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{letter.greeting}</p>
          {letter.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          <p className="whitespace-pre-line pt-2 font-medium text-slate-900 dark:text-slate-100">
            {letter.signOff}
          </p>
        </div>
      )}
    </div>
  );
}
