import { useEffect, useState } from 'react';
import { Copy, Download, Play } from 'lucide-react';
import { api } from '../lib/api';

// ---------- 1. Interactive API Docs & Guardrail Lab ----------
export function ApiAndGuardrailsView() {
  const [spec, setSpec] = useState<Record<string, unknown> | null>(null);
  const [lastResult, setLastResult] = useState<{ label: string; status: number; latencyMs: number; body: unknown } | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    api.openApi().then(setSpec).catch(() => {});
  }, []);

  async function runLabCheck(label: string, method: string, path: string, body?: unknown) {
    setTesting(true);
    try {
      const res = await api.rawTestRequest(method, path, body);
      setLastResult({ label, ...res });
    } finally {
      setTesting(false);
    }
  }

  const paths = (spec?.paths as Record<string, Record<string, { summary?: string; description?: string; responses?: Record<string, { description?: string }> }>>) || {};

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="border-b border-slate-200 pb-5 dark:border-slate-800">
        <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">OpenAPI 3.1 · Exact HTTP Status Codes</p>
        <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">API explorer &amp; guardrail lab</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Inspect every documented endpoint or trigger live validation checks to prove guardrails return consistent HTTP status codes.
        </p>
      </div>

      {/* Interactive Guardrail Lab */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Live guardrail &amp; error code tests</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={testing}
            onClick={() => runLabCheck('Health Check (200)', 'GET', '/api/health')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Play className="h-3.5 w-3.5" /> Health (200)
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() =>
              runLabCheck('Empty JD (400)', 'POST', '/api/sessions', {
                path: 'scratch',
                jobDescription: '',
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Play className="h-3.5 w-3.5" /> Empty JD (400)
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() =>
              runLabCheck('Non-JD Recipe (400)', 'POST', '/api/sessions', {
                path: 'scratch',
                jobDescription: 'Preheat oven to 350F. Mix 2 tablespoons sugar with 1 teaspoon vanilla extract and bake for 30 minutes.',
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Play className="h-3.5 w-3.5" /> Non-JD Recipe (400)
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() =>
              runLabCheck('Unsupported File Type (415)', 'POST', '/api/parse-file', {
                fileName: 'malware.exe',
                fileBase64: btoa('fake-binary'),
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Play className="h-3.5 w-3.5" /> Bad Extension (415)
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={() => runLabCheck('Missing Session (404)', 'GET', '/api/sessions/does-not-exist')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Play className="h-3.5 w-3.5" /> Missing Session (404)
          </button>
        </div>

        {lastResult && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">{lastResult.label}</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                HTTP {lastResult.status} · {lastResult.latencyMs} ms
              </span>
            </div>
            <pre className="mt-2 max-h-48 overflow-auto font-mono text-xs text-slate-700 dark:text-slate-300">
              {JSON.stringify(lastResult.body, null, 2)}
            </pre>
          </div>
        )}
      </div>

      {/* Endpoint Reference */}
      <div className="space-y-3">
        {Object.entries(paths).map(([route, methods]) =>
          Object.entries(methods).map(([method, meta]) => (
            <div key={`${method}-${route}`} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-xs font-bold uppercase text-indigo-700 dark:text-indigo-400">
                  {method}
                </span>
                <code className="font-mono text-sm font-medium text-slate-900 dark:text-slate-100">/api{route}</code>
                <span className="text-sm text-slate-600 dark:text-slate-300">{meta.summary}</span>
              </div>
              {meta.description && (
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{meta.description}</p>
              )}
              {meta.responses && (
                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                  {Object.entries(meta.responses).map(([code, info]) => (
                    <span key={code}>
                      <strong className="font-mono text-slate-900 dark:text-slate-200">{code}</strong>: {info.description}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// ---------- 2. Documentation Viewer (GUIDE, DESIGN, EVAL, README) ----------
const DOC_TABS = [
  { slug: 'guide', label: 'Step-by-Step Guide (GUIDE.md)' },
  { slug: 'design', label: 'Architecture & Design (DESIGN.md)' },
  { slug: 'eval', label: 'Evaluation Report (EVAL.md)' },
  { slug: 'readme', label: 'Overview & Setup (README.md)' },
] as const;

export function DocumentationView({ onNotify }: { onNotify: (msg: string) => void }) {
  const [activeSlug, setActiveSlug] = useState<string>('guide');
  const [content, setContent] = useState('');
  const [filename, setFilename] = useState('GUIDE.md');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    api.getDoc(activeSlug)
      .then((res) => {
        setContent(res.content);
        setFilename(res.filename);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load document.'))
      .finally(() => setLoading(false));
  }, [activeSlug]);

  function handleDownloadMd() {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify(`Downloaded ${filename}`);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">Complete Project Documentation</p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">Engineering guides &amp; reports</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Every design choice, agent prompt, security guardrail, edge case, and benchmark is documented step by step.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!content}
            onClick={() => {
              navigator.clipboard?.writeText(content);
              onNotify(`Copied ${filename}`);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Copy className="h-3.5 w-3.5" /> Copy
          </button>
          <button
            type="button"
            disabled={!content}
            onClick={handleDownloadMd}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            <Download className="h-3.5 w-3.5" /> Download {filename}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-3 dark:border-slate-800" role="tablist">
        {DOC_TABS.map((t) => (
          <button
            key={t.slug}
            type="button"
            role="tab"
            aria-selected={activeSlug === t.slug}
            onClick={() => setActiveSlug(t.slug)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap ${
              activeSlug === t.slug
                ? 'bg-indigo-50 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        {loading && <div className="h-64 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />}
        {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        {!loading && !error && (
          <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-800 dark:text-slate-200">
            {content}
          </pre>
        )}
      </div>
    </div>
  );
}
