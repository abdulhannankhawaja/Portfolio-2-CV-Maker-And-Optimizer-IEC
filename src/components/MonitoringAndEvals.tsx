import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Loader2, Play, RefreshCw } from 'lucide-react';
import type { EvaluationSuiteResult } from '../core/evaluator';
import { api, type MonitoringSummary } from '../lib/api';
import { useTheme } from '../lib/theme';

// ---------- 1. Monitoring & Observability Dashboard (Rubric L) ----------
export function MonitoringView() {
  const { isDark } = useTheme();
  const [data, setData] = useState<MonitoringSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [agentFilter, setAgentFilter] = useState('all');

  async function load() {
    setLoading(true);
    try {
      const res = await api.monitoring();
      setData(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="h-24 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
        <div className="h-64 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
      </div>
    );
  }

  if (!data) return null;

  const filteredTraces =
    agentFilter === 'all'
      ? data.recentTraces
      : data.recentTraces.filter((t) => t.agent === agentFilter);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">Observability · PII-Masked Traces</p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">Agent monitoring &amp; latency</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Emails, phone numbers, and raw CV contents are masked before trace storage. Zero secrets logged.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh metrics
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Tracked sessions</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {data.totalSessions}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {data.pathASessions} Path A · {data.pathBSessions} Path B
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Latency (p50 / p95)</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {data.overallP50Ms} / {data.overallP95Ms} <span className="text-sm font-normal text-slate-500 dark:text-slate-400">ms</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{data.totalTraceSteps} agent steps</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Cost per CV (avg)</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            ${data.avgCostPerCv.toFixed(4)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {(data.totalInputTokens + data.totalOutputTokens).toLocaleString()} est. tokens
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs text-slate-500 dark:text-slate-400">Rejection / error rate</div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {data.errorRatePercent}%
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Includes caught fabrications</div>
        </div>
      </div>

      {/* Per-Agent Latency Chart */}
      {data.byAgent.length > 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Per-agent latency percentiles (ms)</h2>
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.byAgent} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} />
                <XAxis dataKey="agent" tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: isDark ? '#94A3B8' : '#475569' }} />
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
                <Legend wrapperStyle={{ fontSize: 12, color: isDark ? '#CBD5E1' : '#334155' }} />
                <Bar dataKey="p50Ms" name="p50 (ms)" fill={isDark ? '#818CF8' : '#4338CA'} radius={[4, 4, 0, 0]} />
                <Bar dataKey="p95Ms" name="p95 (ms)" fill={isDark ? '#64748B' : '#94A3B8'} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          No session traces recorded yet. Start a Path A or Path B workflow to populate live agent latency and token telemetry.
        </div>
      )}

      {/* Masked Trace Log Table */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Recent PII-masked traces</h2>
          <select
            aria-label="Filter traces by agent"
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">All agents</option>
            {data.byAgent.map((a) => (
              <option key={a.agent} value={a.agent}>{a.agent}</option>
            ))}
          </select>
        </div>
        <div className="max-h-96 overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5">Agent</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Decision (masked)</th>
                <th className="px-4 py-2.5 text-right">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredTraces.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                    No matching trace rows.
                  </td>
                </tr>
              )}
              {filteredTraces.map((t) => (
                <tr key={`${t.sessionId}-${t.id}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                  <td className="px-4 py-2 font-medium text-slate-900 whitespace-nowrap dark:text-slate-100">{t.agent}</td>
                  <td className="px-4 py-2 text-xs text-slate-700 whitespace-nowrap dark:text-slate-300">{t.action}</td>
                  <td className="px-4 py-2 text-xs text-slate-600 dark:text-slate-300">{t.decisionMasked}</td>
                  <td className="px-4 py-2 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap dark:text-slate-300">
                    {t.latencyMs} ms
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ---------- 2. Evaluation Benchmark Suite (Rubric M9 & M10) ----------
export function EvalsView() {
  const { isDark } = useTheme();
  const [result, setResult] = useState<EvaluationSuiteResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    api.latestEvals()
      .then(setResult)
      .finally(() => setLoading(false));
  }, []);

  async function handleRunLive() {
    setRunning(true);
    try {
      const fresh = await api.runEvals();
      setResult(fresh);
    } finally {
      setRunning(false);
    }
  }

  if (loading && !result) {
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="h-24 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
        <div className="h-72 animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800/70" />
      </div>
    );
  }

  if (!result) return null;

  const chartData = result.configs.map((c) => ({
    name: c.name.replace('Multi-Agent ', 'MA '),
    'Fabrication %': c.fabricationRatePercent,
    'Fact Preservation %': c.factPreservationPercent,
    'ATS Avg': c.atsAfterAvg,
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div>
          <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
            Reproducible Benchmark · {result.totalCases} Golden Cases ({result.pathACount} Path A · {result.pathBCount} Path B)
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Multi-agent evaluation &amp; baseline comparison
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Winner: <strong className="text-slate-900 dark:text-slate-100">{result.winner}</strong> · Judge agreement:{' '}
            <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{result.judgeAgreementPercent}%</strong> across {result.humanLabeledCount} labeled cases.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRunLive}
          disabled={running}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-60 whitespace-nowrap dark:bg-indigo-600 dark:hover:bg-indigo-500"
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          {running ? 'Running 16 cases...' : 'Re-run benchmark live'}
        </button>
      </div>

      {/* Config Comparison Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto dark:border-slate-800 dark:bg-slate-900">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
            <tr>
              <th className="px-4 py-3">Configuration</th>
              <th className="px-4 py-3 text-right">Fabrication %</th>
              <th className="px-4 py-3 text-right">Fact Pres. %</th>
              <th className="px-4 py-3 text-right">ATS Avg</th>
              <th className="px-4 py-3 text-right">Quality / 5</th>
              <th className="px-4 py-3 text-right">Latency ms</th>
              <th className="px-4 py-3 text-right">Planted Caught</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {result.configs.map((c, idx) => (
              <tr key={c.name} className={idx === 0 ? 'bg-indigo-50/40 dark:bg-indigo-950/35' : ''}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">{c.name}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{c.description}</div>
                </td>
                <td
                  className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                    c.fabricationRatePercent === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {c.fabricationRatePercent}%
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {c.factPreservationPercent}%
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {c.atsAfterAvg}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {c.qualityRubricScore}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {c.avgLatencyMs}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {c.plantCaughtCount}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Comparison Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Configuration comparison</h2>
        <div className="mt-4 h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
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
              <Legend wrapperStyle={{ fontSize: 12, color: isDark ? '#CBD5E1' : '#334155' }} />
              <Bar dataKey="Fact Preservation %" fill={isDark ? '#818CF8' : '#4338CA'} radius={[4, 4, 0, 0]} />
              <Bar dataKey="ATS Avg" fill={isDark ? '#4ADE80' : '#15803D'} radius={[4, 4, 0, 0]} />
              <Bar dataKey="Fabrication %" fill={isDark ? '#F87171' : '#B91C1C'} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Per-Case Results */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">16 golden test case results</h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
            <tr>
              <th className="px-4 py-2.5">ID</th>
              <th className="px-4 py-2.5">Scenario</th>
              <th className="px-4 py-2.5">Path</th>
              <th className="px-4 py-2.5">Fit</th>
              <th className="px-4 py-2.5 text-right">ATS</th>
              <th className="px-4 py-2.5 text-right">Fab %</th>
              <th className="px-4 py-2.5 text-right">Latency</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {result.cases.map((row) => (
              <tr key={row.caseId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                <td className="px-4 py-2 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{row.caseId}</td>
                <td className="px-4 py-2">
                  <div className="font-medium text-slate-800 dark:text-slate-200">{row.title}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {row.category}
                    {row.guardrailTriggered ? ' · Guardrail triggered' : ''}
                    {row.plantedCaught ? ' · Planted fake caught' : ''}
                  </div>
                </td>
                <td className="px-4 py-2 text-xs capitalize text-slate-600 dark:text-slate-300">{row.path === 'scratch' ? 'A' : 'B'}</td>
                <td className="px-4 py-2 text-xs font-medium capitalize text-slate-700 dark:text-slate-300">{row.fitLevel}</td>
                <td className="px-4 py-2 text-right font-mono text-xs tabular-nums text-slate-900 dark:text-slate-100">
                  {typeof row.atsBefore === 'number' ? `${row.atsBefore} → ${row.atsAfter}` : row.atsAfter}
                </td>
                <td className="px-4 py-2 text-right font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-400">
                  {row.fabricationRate}%
                </td>
                <td className="px-4 py-2 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300">
                  {row.latencyMs} ms
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Honest Failure Analysis */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Honest failure analysis &amp; limitations</h2>
        <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-sm text-slate-600 dark:text-slate-300">
          {result.failureNotes.map((note, idx) => (
            <li key={idx}>{note}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
