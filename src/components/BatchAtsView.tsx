import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  FileUp,
  FolderClock,
  Globe,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { APP_CONFIG } from '../core/config';
import { SAMPLE_BATCH_PRESET } from '../core/batchAts';
import type { BatchScanRecord, BatchVariantInput, SessionState } from '../core/schemas';
import { api, type BatchScanSummary, type SessionSummary } from '../lib/api';
import { BatchAtsResults } from './BatchAtsResults';

type ScannerTab = 'setup' | 'results' | 'history';
type AddMode = 'sessions' | 'paste' | 'upload';

interface QueuedVariant extends BatchVariantInput {
  id: string;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

const SOURCE_LABELS: Record<BatchVariantInput['sourceType'], string> = {
  'saved-session': 'Saved session',
  pasted: 'Pasted text',
  uploaded: 'Uploaded file',
  sample: 'Sample preset',
};

export function BatchAtsView({
  activeSession,
  refreshKey,
  onPromoteToResults,
  onNotify,
}: {
  activeSession: SessionState | null;
  refreshKey: string;
  onPromoteToResults: (session: SessionState, reusedSession: boolean) => void;
  onNotify: (msg: string) => void;
}) {
  const [tab, setTab] = useState<ScannerTab>('setup');
  const [addMode, setAddMode] = useState<AddMode>('sessions');

  const [scanTitle, setScanTitle] = useState('');
  const [jdText, setJdText] = useState(activeSession?.jobDescriptionRaw || '');
  const [jdUrl, setJdUrl] = useState('');
  const [variants, setVariants] = useState<QueuedVariant[]>([]);

  const [pasteLabel, setPasteLabel] = useState('');
  const [pasteText, setPasteText] = useState('');

  const [savedSessions, setSavedSessions] = useState<SessionSummary[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  const [history, setHistory] = useState<BatchScanSummary[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [activeRecord, setActiveRecord] = useState<BatchScanRecord | null>(null);

  const [parsingJd, setParsingJd] = useState(false);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [uploadingVariants, setUploadingVariants] = useState(false);
  const [runningScan, setRunningScan] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const jdFileRef = useRef<HTMLInputElement>(null);
  const variantFilesRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeSession?.jobDescriptionRaw && !jdText.trim()) {
      setJdText(activeSession.jobDescriptionRaw);
    }
  }, [activeSession?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadLists() {
    setLoadingSessions(true);
    setLoadingHistory(true);
    try {
      const [sessRes, histRes] = await Promise.all([api.listSessions(), api.listBatchScans()]);
      setSavedSessions(sessRes.sessions);
      setHistory(histRes.scans);
    } catch {
      // Keep UI usable even if list refresh fails
    } finally {
      setLoadingSessions(false);
      setLoadingHistory(false);
    }
  }

  useEffect(() => {
    loadLists();
  }, [refreshKey]);

  function loadSampleBatch() {
    setError('');
    setScanTitle(SAMPLE_BATCH_PRESET.title);
    setJdText(SAMPLE_BATCH_PRESET.jd);
    setVariants(
      SAMPLE_BATCH_PRESET.variants.map((v, i) => ({
        id: `sample-${i}-${Date.now().toString(36)}`,
        label: v.label,
        sourceType: v.sourceType,
        fileName: v.fileName,
        cvText: v.cvText,
      }))
    );
    onNotify('Loaded 3 sample CV variants and target job description.');
  }

  function handleReuseActiveJd() {
    if (!activeSession?.jobDescriptionRaw) return;
    setJdText(activeSession.jobDescriptionRaw);
    setScanTitle(`${activeSession.jobProfile.title} — Variant Comparison`);
    setError('');
    onNotify('Loaded JD from active session.');
  }

  async function handleJdUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setParsingJd(true);
    try {
      const b64 = await readFileAsBase64(file);
      const parsed = await api.parseFile(file.name, b64);
      setJdText(parsed.text);
      onNotify(`Loaded job description from ${file.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse job description file.');
    } finally {
      setParsingJd(false);
      if (jdFileRef.current) jdFileRef.current.value = '';
    }
  }

  async function handleFetchJdUrl() {
    if (!jdUrl.trim()) return;
    setError('');
    setFetchingUrl(true);
    try {
      const res = await api.fetchJdUrl(jdUrl.trim());
      setJdText(res.text);
      onNotify('Fetched job description text from URL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch URL.');
    } finally {
      setFetchingUrl(false);
    }
  }

  function toggleSavedSession(session: SessionSummary) {
    setError('');
    const existing = variants.find((v) => v.sessionId === session.id);
    if (existing) {
      setVariants((prev) => prev.filter((v) => v.sessionId !== session.id));
      return;
    }
    if (variants.length >= APP_CONFIG.maxBatchVariants) {
      setError(`Maximum of ${APP_CONFIG.maxBatchVariants} variants per batch scan.`);
      return;
    }
    const label = `${session.candidateName || 'Candidate'} — ${session.roleTitle}`.slice(0, 100);
    setVariants((prev) => [
      ...prev,
      {
        id: `sess-${session.id}`,
        label,
        sourceType: 'saved-session',
        sessionId: session.id,
      },
    ]);
  }

  function handleAddPastedVariant() {
    setError('');
    if (!pasteText.trim()) {
      setError('Paste CV text before adding a variant.');
      return;
    }
    if (variants.length >= APP_CONFIG.maxBatchVariants) {
      setError(`Maximum of ${APP_CONFIG.maxBatchVariants} variants per batch scan.`);
      return;
    }
    const label = pasteLabel.trim() || `Pasted Variant ${variants.length + 1}`;
    setVariants((prev) => [
      ...prev,
      {
        id: `paste-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        label: label.slice(0, 100),
        sourceType: 'pasted',
        cvText: pasteText.trim(),
        sizeBytes: pasteText.trim().length,
      },
    ]);
    setPasteLabel('');
    setPasteText('');
    onNotify(`Added "${label}" to batch queue.`);
  }

  async function handleUploadVariantFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setError('');

    const remaining = APP_CONFIG.maxBatchVariants - variants.length;
    if (remaining <= 0) {
      setError(`Maximum of ${APP_CONFIG.maxBatchVariants} variants already queued.`);
      if (variantFilesRef.current) variantFilesRef.current.value = '';
      return;
    }

    const batch = files.slice(0, remaining);
    setUploadingVariants(true);
    const added: QueuedVariant[] = [];
    const errors: string[] = [];

    await Promise.all(
      batch.map(async (file) => {
        try {
          const b64 = await readFileAsBase64(file);
          const parsed = await api.parseFile(file.name, b64);
          added.push({
            id: `file-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
            label: file.name.replace(/\.[^.]+$/, '').slice(0, 100) || file.name,
            sourceType: 'uploaded',
            fileName: file.name,
            sizeBytes: parsed.sizeBytes,
            cvText: parsed.text,
          });
        } catch (err) {
          errors.push(`${file.name}: ${err instanceof Error ? err.message : 'parse failed'}`);
        }
      })
    );

    if (added.length > 0) {
      setVariants((prev) => [...prev, ...added].slice(0, APP_CONFIG.maxBatchVariants));
      onNotify(`Added ${added.length} uploaded CV variant(s).`);
    }
    if (errors.length > 0) {
      setError(errors.join(' · '));
    } else if (files.length > remaining) {
      setError(`Added first ${remaining} file(s); batch cap is ${APP_CONFIG.maxBatchVariants}.`);
    }

    setUploadingVariants(false);
    if (variantFilesRef.current) variantFilesRef.current.value = '';
  }

  function handleRenameVariant(id: string, nextLabel: string) {
    setVariants((prev) => prev.map((v) => (v.id === id ? { ...v, label: nextLabel.slice(0, 100) } : v)));
  }

  function handleRemoveVariant(id: string) {
    setVariants((prev) => prev.filter((v) => v.id !== id));
  }

  async function handleRunScan() {
    setError('');
    if (!jdText.trim()) {
      setError('Please enter or upload a target job description first.');
      return;
    }
    if (variants.length < APP_CONFIG.minBatchVariants) {
      setError(`Add at least ${APP_CONFIG.minBatchVariants} CV variants to run a comparison.`);
      return;
    }
    setRunningScan(true);
    try {
      const record = await api.runBatchScan({
        title: scanTitle.trim() || undefined,
        jobDescription: jdText,
        variants: variants.map((v) => ({
          id: v.id,
          label: v.label.trim() || 'Untitled Variant',
          sourceType: v.sourceType,
          sessionId: v.sessionId,
          cvText: v.cvText,
          fileName: v.fileName,
          sizeBytes: v.sizeBytes,
        })),
      });
      setActiveRecord(record);
      setTab('results');
      await loadLists();
      onNotify(`Scanned ${record.variantCount} variants in ${record.totalLatencyMs} ms.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch ATS scan failed.');
    } finally {
      setRunningScan(false);
    }
  }

  async function handleOpenHistoryScan(id: string) {
    setOpeningId(id);
    setError('');
    try {
      const rec = await api.getBatchScan(id);
      setActiveRecord(rec);
      setTab('results');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not open saved batch scan.');
    } finally {
      setOpeningId(null);
    }
  }

  async function handleDeleteScan(id: string) {
    try {
      await api.deleteBatchScan(id);
      setHistory((prev) => prev.filter((h) => h.id !== id));
      if (activeRecord?.id === id) {
        setActiveRecord(null);
        setTab('setup');
      }
      onNotify('Batch scan permanently deleted.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function handlePromoteVariant(variantId?: string) {
    if (!activeRecord) return;
    try {
      const { session, reusedSession } = await api.promoteBatchVariant(activeRecord.id, variantId);
      onPromoteToResults(session, reusedSession);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not promote variant to Results Studio.');
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Page Heading */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
            Offline-First · Deterministic 5-Dimension Scoring · Max {APP_CONFIG.maxBatchVariants} Variants
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Batch ATS scanner
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-400">
            Compare multiple tailored CV variants against one job posting side by side. Combine saved sessions, pasted drafts, and PDF/DOCX uploads without external API calls.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            loadSampleBatch();
            setTab('setup');
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
        >
          <Sparkles className="h-3.5 w-3.5 text-indigo-700 dark:text-indigo-400" />
          Load sample batch (3 CVs)
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 pb-3 dark:border-slate-800" role="tablist" aria-label="Batch scanner views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'setup'}
          onClick={() => setTab('setup')}
          className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'setup'
              ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
          }`}
        >
          1. Configure Batch ({variants.length})
        </button>
        <button
          type="button"
          role="tab"
          disabled={!activeRecord}
          aria-selected={tab === 'results'}
          onClick={() => setTab('results')}
          className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${
            tab === 'results'
              ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
          }`}
        >
          2. Results &amp; Matrix
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          onClick={() => setTab('history')}
          className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
            tab === 'history'
              ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
          }`}
        >
          3. Scan History ({history.length})
        </button>
      </div>

      {/* TAB 1: SETUP */}
      {tab === 'setup' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Left Column: Target Job Description */}
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Target job description</h2>
                <div className="flex flex-wrap items-center gap-2">
                  {activeSession && (
                    <button
                      type="button"
                      onClick={handleReuseActiveJd}
                      className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 hover:bg-indigo-100 whitespace-nowrap dark:border-indigo-800/70 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-950"
                    >
                      Reuse active JD
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => jdFileRef.current?.click()}
                    disabled={parsingJd}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {parsingJd ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5" />}
                    Upload JD
                  </button>
                  <input
                    ref={jdFileRef}
                    type="file"
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleJdUpload}
                    className="hidden"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="batch-title" className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Batch label (optional)
                </label>
                <input
                  id="batch-title"
                  type="text"
                  value={scanTitle}
                  onChange={(e) => setScanTitle(e.target.value)}
                  placeholder="e.g., Senior Backend Engineer — Q1 Tailored Drafts"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500"
                />
              </div>

              <textarea
                aria-label="Target job description for batch scan"
                rows={10}
                value={jdText}
                onChange={(e) => setJdText(e.target.value)}
                placeholder="Paste the job posting you want to test all CV variants against..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500"
              />

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Globe className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400 dark:text-slate-500" />
                  <input
                    type="url"
                    aria-label="Job posting URL"
                    value={jdUrl}
                    onChange={(e) => setJdUrl(e.target.value)}
                    placeholder="Optional: import from public job URL (https://...)"
                    className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleFetchJdUrl}
                  disabled={fetchingUrl || !jdUrl.trim()}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {fetchingUrl ? 'Fetching...' : 'Fetch URL'}
                </button>
              </div>
            </div>

            {/* Right Column: Add CV Variants */}
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Add CV variants ({variants.length} / {APP_CONFIG.maxBatchVariants})
                </h2>
                <div className="inline-flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800" role="group" aria-label="Variant source">
                  {(
                    [
                      { id: 'sessions', label: 'Saved' },
                      { id: 'paste', label: 'Paste' },
                      { id: 'upload', label: 'Upload' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setAddMode(m.id)}
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        addMode === m.id
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {addMode === 'sessions' && (
                <div className="space-y-2">
                  {loadingSessions ? (
                    <div className="space-y-2 py-4">
                      <div className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
                      <div className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
                    </div>
                  ) : savedSessions.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      No saved sessions yet for this workspace. Paste text, upload files, or click &ldquo;Load sample batch&rdquo; above.
                    </div>
                  ) : (
                    <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                      {savedSessions.map((s) => {
                        const checked = variants.some((v) => v.sessionId === s.id);
                        return (
                          <label
                            key={s.id}
                            className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/60"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleSavedSession(s)}
                                className="h-4 w-4 rounded border-slate-300 text-indigo-700 accent-indigo-600 focus:ring-indigo-600 dark:border-slate-600 dark:bg-slate-950"
                              />
                              <div className="min-w-0">
                                <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                                  {s.candidateName || 'Candidate'} — {s.roleTitle}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {s.path === 'optimize' ? 'Path B' : 'Path A'} · {s.status}
                                </div>
                              </div>
                            </div>
                            <span className="font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap dark:text-slate-300">
                              {typeof s.atsAfter === 'number'
                                ? `${s.atsAfter}/100`
                                : typeof s.atsBefore === 'number'
                                ? `${s.atsBefore}/100`
                                : '—'}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {addMode === 'paste' && (
                <div className="space-y-2.5">
                  <input
                    type="text"
                    aria-label="Variant label"
                    value={pasteLabel}
                    onChange={(e) => setPasteLabel(e.target.value)}
                    placeholder="Variant name (e.g., Backend Focus v2)"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500"
                  />
                  <textarea
                    aria-label="Variant CV text"
                    rows={6}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder="Paste plain-text CV content for this variant..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddPastedVariant}
                    disabled={!pasteText.trim() || variants.length >= APP_CONFIG.maxBatchVariants}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add variant to queue
                  </button>
                </div>
              )}

              {addMode === 'upload' && (
                <div className="space-y-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center dark:border-slate-700 dark:bg-slate-800/40">
                  <FileUp className="mx-auto h-6 w-6 text-slate-400 dark:text-slate-500" />
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Upload multiple PDF, DOCX, TXT, or MD CVs
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Max 5 MB per file · Up to {APP_CONFIG.maxBatchVariants} variants total · Parsed locally on server
                  </p>
                  <button
                    type="button"
                    onClick={() => variantFilesRef.current?.click()}
                    disabled={uploadingVariants || variants.length >= APP_CONFIG.maxBatchVariants}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                  >
                    {uploadingVariants ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Parsing files...
                      </>
                    ) : (
                      'Select CV files'
                    )}
                  </button>
                  <input
                    ref={variantFilesRef}
                    type="file"
                    multiple
                    accept=".pdf,.docx,.txt,.md"
                    onChange={handleUploadVariantFiles}
                    className="hidden"
                  />
                </div>
              )}

              {/* Queued Variants List */}
              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Queued for scan</span>
                  {variants.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setVariants([])}
                      className="text-xs font-medium text-slate-500 hover:text-red-700 dark:text-slate-400 dark:hover:text-red-400"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                {variants.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    Add at least {APP_CONFIG.minBatchVariants} variants from Saved, Paste, or Upload to enable scanning.
                  </p>
                ) : (
                  <div className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                    {variants.map((v, idx) => (
                      <div key={v.id} className="flex items-center gap-2.5 px-3 py-2">
                        <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                          {idx + 1}.
                        </span>
                        <input
                          type="text"
                          aria-label={`Label for variant ${idx + 1}`}
                          value={v.label}
                          onChange={(e) => handleRenameVariant(v.id, e.target.value)}
                          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs font-medium text-slate-900 hover:border-slate-200 focus:border-indigo-500 focus:outline-none dark:text-slate-100 dark:hover:border-slate-700 dark:focus:border-indigo-400"
                        />
                        <span className="hidden text-[11px] text-slate-500 sm:inline whitespace-nowrap dark:text-slate-400">
                          {SOURCE_LABELS[v.sourceType]}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${v.label}`}
                          onClick={() => handleRemoveVariant(v.id)}
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:text-slate-500 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300" role="alert">
              {error}
            </div>
          )}

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Runs offline in milliseconds using identical 5-dimension ATS scoring · Neutralizes prompt injections automatically.
            </p>
            <button
              type="button"
              onClick={handleRunScan}
              disabled={runningScan}
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-60 whitespace-nowrap dark:bg-indigo-600 dark:hover:bg-indigo-500"
            >
              {runningScan ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scanning {variants.length} variants...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  Run Batch Scan
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: RESULTS */}
      {tab === 'results' && activeRecord && (
        <BatchAtsResults
          record={activeRecord}
          onDelete={handleDeleteScan}
          onPromoteVariant={handlePromoteVariant}
          onNotify={onNotify}
          onNewScan={() => setTab('setup')}
        />
      )}

      {/* TAB 3: HISTORY */}
      {tab === 'history' && (
        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Saved batch scan history</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">Private to your current workspace</span>
          </div>

          {loadingHistory ? (
            <div className="space-y-2 p-5">
              <div className="h-12 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              <div className="h-12 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
            </div>
          ) : history.length === 0 ? (
            <div className="p-10 text-center">
              <FolderClock className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
              <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">No saved batch scans yet</h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Run a batch comparison of 2 or more CV variants to save results here for later review.
              </p>
              <button
                type="button"
                onClick={() => {
                  loadSampleBatch();
                  setTab('setup');
                }}
                className="mt-4 rounded-lg bg-indigo-700 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
              >
                Load sample batch
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5">Batch scan</th>
                    <th className="px-4 py-2.5">Winner</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">Variants</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">Top Score</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">Spread</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">Latency</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {history.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{item.title}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {new Date(item.createdAt).toLocaleString()}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">{item.topVariantLabel}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                        {item.variantCount}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-indigo-700 dark:text-indigo-400">
                        {item.topScore}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                        {item.scoreSpread} pts
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap dark:text-slate-400">
                        {item.totalLatencyMs} ms
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={openingId === item.id}
                            onClick={() => handleOpenHistoryScan(item.id)}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                          >
                            {openingId === item.id ? 'Opening...' : 'Open'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${item.title}`}
                            onClick={() => handleDeleteScan(item.id)}
                            className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:text-slate-500 dark:hover:bg-red-950/60 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
