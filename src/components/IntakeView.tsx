import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowRight, FileUp, Globe, Loader2, ShieldCheck } from 'lucide-react';
import { SUPPORTED_TEMPLATES, type TemplateId } from '../core/config';
import { SAMPLE_PRESETS } from '../core/samples';
import type { EngineMode, SessionState, WorkflowPath } from '../core/schemas';
import { api } from '../lib/api';

interface IntakeViewProps {
  geminiConfigured: boolean;
  onSessionStarted: (session: SessionState) => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export function IntakeView({ geminiConfigured, onSessionStarted }: IntakeViewProps) {
  const [path, setPath] = useState<WorkflowPath>('optimize');
  const [jdText, setJdText] = useState<string>(SAMPLE_PRESETS.pathBBackend.jd);
  const [cvText, setCvText] = useState<string>(SAMPLE_PRESETS.pathBBackend.cv);
  const [cvFileName, setCvFileName] = useState<string>('elena_rostova_sample.txt');
  const [cvSizeBytes, setCvSizeBytes] = useState<number>(SAMPLE_PRESETS.pathBBackend.cv.length);
  const [jdUrl, setJdUrl] = useState('');
  const [templateId, setTemplateId] = useState<TemplateId>('modern-linear');
  const [engineMode, setEngineMode] = useState<EngineMode>('offline-local');
  const [includeCoverLetter, setIncludeCoverLetter] = useState(true);

  const [parsingCv, setParsingCv] = useState(false);
  const [parsingJd, setParsingJd] = useState(false);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const cvFileInputRef = useRef<HTMLInputElement>(null);
  const jdFileInputRef = useRef<HTMLInputElement>(null);

  function loadPreset(presetKey: keyof typeof SAMPLE_PRESETS) {
    const preset = SAMPLE_PRESETS[presetKey];
    setPath(preset.path);
    setJdText(preset.jd);
    setCvText(preset.cv);
    setCvFileName(preset.cv ? `${preset.id}.txt` : '');
    setCvSizeBytes(preset.cv.length);
    setError('');
    setNotice(`Loaded preset: ${preset.label}`);
  }

  async function handleCvUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    setParsingCv(true);
    try {
      const b64 = await readFileAsBase64(file);
      const parsed = await api.parseFile(file.name, b64);
      setCvText(parsed.text);
      setCvFileName(file.name);
      setCvSizeBytes(parsed.sizeBytes);
      setNotice(`Extracted ${parsed.text.length.toLocaleString()} characters from ${file.name} (${parsed.pageCount} page(s)).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract text from CV.');
    } finally {
      setParsingCv(false);
      if (cvFileInputRef.current) cvFileInputRef.current.value = '';
    }
  }

  async function handleJdFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    setParsingJd(true);
    try {
      const b64 = await readFileAsBase64(file);
      const parsed = await api.parseFile(file.name, b64);
      setJdText(parsed.text);
      setNotice(`Loaded job description from ${file.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse job description file.');
    } finally {
      setParsingJd(false);
      if (jdFileInputRef.current) jdFileInputRef.current.value = '';
    }
  }

  async function handleFetchJdUrl() {
    if (!jdUrl.trim()) return;
    setError('');
    setNotice('');
    setFetchingUrl(true);
    try {
      const res = await api.fetchJdUrl(jdUrl.trim());
      setJdText(res.text);
      setNotice('Fetched job description text from URL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch URL.');
    } finally {
      setFetchingUrl(false);
    }
  }

  async function handleStart(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const session = await api.startSession({
        path,
        jobDescription: jdText,
        cvText: path === 'optimize' ? cvText : undefined,
        cvFileName: path === 'optimize' ? cvFileName || 'uploaded_cv.txt' : undefined,
        cvSizeBytes: path === 'optimize' ? cvSizeBytes || cvText.length : undefined,
        templateId,
        engineMode,
        includeCoverLetter,
      });
      onSessionStarted(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start session.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      {/* Hero framing */}
      <div className="border-b border-slate-200 pb-6 dark:border-slate-800">
        <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
          Multi-Agent Studio · Offline-First · Zero Fabrication Guarantee
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Build or optimize a CV without inventing a single fact
        </h1>
        <p className="mt-2 max-w-3xl text-base text-slate-600 dark:text-slate-400">
          Analyze any job description, gather verified career facts through targeted interviewing or CV parsing, audit every claim with an independent Fact-Checker, and export identical ATS-safe PDF and DOCX files.
        </p>
      </div>

      {/* Quick Synthetic Presets */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Try a synthetic test scenario</h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">Zero real personal data</span>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(SAMPLE_PRESETS).map(([key, preset]) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => loadPreset(key as keyof typeof SAMPLE_PRESETS)}
              className="group flex h-full flex-col items-start justify-start rounded-lg border border-slate-200 bg-white p-3.5 text-left transition-colors hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-500/60 dark:hover:bg-indigo-950/40"
            >
              <div className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
                {preset.path === 'scratch' ? 'Path A · Scratch' : 'Path B · Optimize'}
              </div>
              <div className="mt-1 text-sm font-semibold text-slate-900 group-hover:text-indigo-800 dark:text-slate-100 dark:group-hover:text-indigo-300">
                {preset.label.replace(/\s*\(Path [AB]\)$/, '')}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{preset.description}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Intake Form */}
      <form onSubmit={handleStart} className="space-y-6 rounded-xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        {/* Path Segmented Control */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">01. Select workflow path</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Single conditional orchestrator routes your session based on the chosen path.
            </p>
          </div>
          <div className="flex w-full flex-col rounded-lg bg-slate-100 p-1 sm:inline-flex sm:w-auto sm:flex-row dark:bg-slate-800" role="group" aria-label="Workflow path">
            <button
              type="button"
              onClick={() => setPath('optimize')}
              className={`rounded-md px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap sm:px-4 ${
                path === 'optimize'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Optimize my CV (Path B)
            </button>
            <button
              type="button"
              onClick={() => setPath('scratch')}
              className={`rounded-md px-3.5 py-2 text-sm font-medium transition-colors whitespace-nowrap sm:px-4 ${
                path === 'scratch'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Build from scratch (Path A)
            </button>
          </div>
        </div>

        {/* Inputs Grid */}
        <div className={`grid gap-6 ${path === 'optimize' ? 'lg:grid-cols-2' : 'grid-cols-1'}`}>
          {/* Job Description */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="jd-input" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Target job description
              </label>
              <button
                type="button"
                onClick={() => jdFileInputRef.current?.click()}
                disabled={parsingJd}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {parsingJd ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5" />}
                Upload JD file
              </button>
              <input
                ref={jdFileInputRef}
                type="file"
                accept=".pdf,.docx,.txt,.md"
                onChange={handleJdFileUpload}
                className="hidden"
              />
            </div>

            <textarea
              id="jd-input"
              rows={11}
              value={jdText}
              onChange={(e) => setJdText(e.target.value)}
              placeholder="Paste the full job posting (role, responsibilities, must-have skills, qualifications)..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500"
            />

            {/* Optional JD URL Import */}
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
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {fetchingUrl ? 'Fetching...' : 'Fetch URL'}
              </button>
            </div>
          </div>

          {/* Existing CV (Path B) */}
          {path === 'optimize' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="cv-input" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Your current CV
                </label>
                <button
                  type="button"
                  onClick={() => cvFileInputRef.current?.click()}
                  disabled={parsingCv}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {parsingCv ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5" />}
                  Upload PDF / DOCX / TXT / MD
                </button>
                <input
                  ref={cvFileInputRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  onChange={handleCvUpload}
                  className="hidden"
                />
              </div>

              <textarea
                id="cv-input"
                rows={11}
                value={cvText}
                onChange={(e) => {
                  setCvText(e.target.value);
                  setCvSizeBytes(e.target.value.length);
                }}
                placeholder="Upload a PDF, DOCX, TXT, MD, or LinkedIn PDF export — or paste your CV text here..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500"
              />

              <p className="text-xs text-slate-500 dark:text-slate-400">
                {cvFileName ? `Active source: ${cvFileName} · ` : ''}Max 5 MB · Automatically flattens two-column/table layouts &amp; flags scanned image-only PDFs.
              </p>
            </div>
          )}
        </div>

        {/* Configuration Row */}
        <div className="grid gap-4 border-t border-slate-200 pt-5 md:grid-cols-3 dark:border-slate-800">
          <div>
            <label htmlFor="template-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              ATS template
            </label>
            <select
              id="template-select"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value as TemplateId)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500"
            >
              {SUPPORTED_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="engine-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Execution engine
            </label>
            <select
              id="engine-select"
              value={engineMode}
              onChange={(e) => setEngineMode(e.target.value as EngineMode)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:border-indigo-500"
            >
              <option value="offline-local">Offline Local Scripted (Zero API · $0)</option>
              <option value="hybrid-gemini">
                Optional Gemini Hybrid {geminiConfigured ? '(Configured)' : '(Fallback to local)'}
              </option>
            </select>
          </div>

          <div className="flex items-end pb-1">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={includeCoverLetter}
                onChange={(e) => setIncludeCoverLetter(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-700 accent-indigo-600 focus:ring-indigo-600 dark:border-slate-600 dark:bg-slate-950"
              />
              <span>Generate Fact-Checked Cover Letter</span>
            </label>
          </div>
        </div>

        {/* Feedback */}
        {notice && (
          <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-sm text-indigo-800 dark:border-indigo-800/70 dark:bg-indigo-950/50 dark:text-indigo-200">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300" role="alert">
            {error}
          </div>
        )}

        {/* Submit */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Guardrails automatically neutralize hidden prompt injections &amp; protect personal privacy.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-800 disabled:opacity-60 whitespace-nowrap shrink-0 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Analyzing...
              </>
            ) : (
              <>
                {path === 'optimize' ? 'Run Gap Analysis' : 'Start Targeted Interview'}
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
