import { useMemo, useState } from 'react';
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
import {
  ArrowRight,
  ArrowUpDown,
  Download,
  Loader2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { buildBatchCsv } from '../core/batchAts';
import type { BatchScanRecord, BatchVariantResult } from '../core/schemas';
import { FilteredNoiseDisclosure } from './FilteredNoiseDisclosure';
import { useTheme } from '../lib/theme';

type SortKey = 'rank' | 'score' | 'keywords' | 'mustHave' | 'structure' | 'length' | 'dates';
type MatrixFilter = 'all' | 'must-have' | 'nice-to-have' | 'missing-top';

const SOURCE_LABELS: Record<BatchVariantResult['sourceType'], string> = {
  'saved-session': 'Saved session',
  pasted: 'Pasted text',
  uploaded: 'Uploaded file',
  sample: 'Sample preset',
};

function fitColorClass(fit: BatchVariantResult['report']['fitLevel']): string {
  if (fit === 'strong') return 'text-emerald-700 dark:text-emerald-400';
  if (fit === 'moderate') return 'text-amber-700 dark:text-amber-400';
  return 'text-red-700 dark:text-red-400';
}

function downloadBlob(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function BatchAtsResults({
  record,
  onDelete,
  onPromoteVariant,
  onNotify,
  onNewScan,
}: {
  record: BatchScanRecord;
  onDelete: (id: string) => Promise<void>;
  onPromoteVariant?: (variantId?: string) => Promise<void>;
  onNotify: (msg: string) => void;
  onNewScan: () => void;
}) {
  const { isDark } = useTheme();
  const [sortKey, setSortKey] = useState<SortKey>('rank');
  const [sortAsc, setSortAsc] = useState(true);
  const [matrixFilter, setMatrixFilter] = useState<MatrixFilter>('all');
  const [selectedVariant, setSelectedVariant] = useState<BatchVariantResult | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [promotingId, setPromotingId] = useState<string | null>(null);

  const topVariant = record.variants[0];

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(key === 'rank');
    }
  }

  const sortedVariants = useMemo(() => {
    const copy = [...record.variants];
    copy.sort((a, b) => {
      let valA = 0;
      let valB = 0;
      switch (sortKey) {
        case 'rank':
          valA = a.rank;
          valB = b.rank;
          break;
        case 'score':
          valA = a.report.score;
          valB = b.report.score;
          break;
        case 'keywords':
          valA = a.report.breakdown.keywordCoverage;
          valB = b.report.breakdown.keywordCoverage;
          break;
        case 'mustHave':
          valA = a.report.breakdown.mustHaveMatch;
          valB = b.report.breakdown.mustHaveMatch;
          break;
        case 'structure':
          valA = a.report.breakdown.sectionStructure;
          valB = b.report.breakdown.sectionStructure;
          break;
        case 'length':
          valA = a.report.breakdown.lengthAndDensity;
          valB = b.report.breakdown.lengthAndDensity;
          break;
        case 'dates':
          valA = a.report.breakdown.dateAndFormatConsistency;
          valB = b.report.breakdown.dateAndFormatConsistency;
          break;
      }
      return sortAsc ? valA - valB : valB - valA;
    });
    return copy;
  }, [record.variants, sortKey, sortAsc]);

  const chartData = useMemo(() => {
    const dims = [
      { key: 'keywordCoverage', label: 'Keywords (45)' },
      { key: 'mustHaveMatch', label: 'Must-Have (25)' },
      { key: 'sectionStructure', label: 'Structure (15)' },
      { key: 'lengthAndDensity', label: 'Length (10)' },
      { key: 'dateAndFormatConsistency', label: 'Dates (5)' },
    ] as const;

    return dims.map((dim) => {
      const row: Record<string, string | number> = { dimension: dim.label };
      record.variants.forEach((v, idx) => {
        row[`v${idx}`] = v.report.breakdown[dim.key];
      });
      return row;
    });
  }, [record.variants]);

  const BAR_COLORS = isDark
    ? [
        '#818CF8',
        '#2DD4BF',
        '#FBBF24',
        '#94A3B8',
        '#A78BFA',
        '#38BDF8',
        '#FB7185',
        '#4ADE80',
        '#F59E0B',
        '#CBD5E1',
      ]
    : [
        '#4338CA',
        '#0F766E',
        '#D97706',
        '#64748B',
        '#7C3AED',
        '#0284C7',
        '#BE123C',
        '#15803D',
        '#92400E',
        '#475569',
      ];

  const filteredMatrix = useMemo(() => {
    return record.keywordMatrix.filter((row) => {
      if (matrixFilter === 'must-have') return row.priority === 'must-have';
      if (matrixFilter === 'nice-to-have') return row.priority === 'nice-to-have';
      if (matrixFilter === 'missing-top') {
        return topVariant ? row.statuses[topVariant.id] !== 'matched' : true;
      }
      return true;
    });
  }, [record.keywordMatrix, matrixFilter, topVariant]);

  const topMustCovered = useMemo(() => {
    if (!topVariant) return { matched: 0, total: record.mustHaveCount };
    const mustRows = record.keywordMatrix.filter((r) => r.priority === 'must-have');
    const matched = mustRows.filter((r) => r.statuses[topVariant.id] === 'matched').length;
    return { matched, total: mustRows.length };
  }, [record.keywordMatrix, record.mustHaveCount, topVariant]);

  function handleExportCsv() {
    const slug = record.roleTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32);
    downloadBlob(buildBatchCsv(record), 'text/csv;charset=utf-8;', `${slug}_Batch_ATS.csv`);
    onNotify('Downloaded CSV batch ATS report.');
  }

  function handleExportJson() {
    const slug = record.roleTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 32);
    const exportPayload = {
      ...record,
      variants: record.variants.map(({ sanitizedCvText: _raw, ...rest }) => rest),
    };
    downloadBlob(JSON.stringify(exportPayload, null, 2), 'application/json', `${slug}_Batch_ATS.json`);
    onNotify('Downloaded JSON batch ATS report.');
  }

  async function handlePromote(variantId?: string) {
    if (!onPromoteVariant) return;
    setPromotingId(variantId || '__winner__');
    try {
      await onPromoteVariant(variantId);
    } finally {
      setPromotingId(null);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      await onDelete(record.id);
    } finally {
      setDeleting(false);
    }
  }

  const flaggedVariants = record.variants.filter((v) => v.injectionWarnings.length > 0);

  return (
    <div className="space-y-6">
      {/* Header & Export Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
        <div className="min-w-0">
          <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
            Batch ATS Report · {record.variantCount} variants · {record.totalLatencyMs} ms local · $0 API cost
          </p>
          <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">{record.title}</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Role: {record.roleTitle}
            {record.company ? ` at ${record.company}` : ''} · Scanned {new Date(record.createdAt).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onPromoteVariant && (
            <button
              type="button"
              onClick={() => handlePromote(topVariant?.id)}
              disabled={promotingId !== null || deleting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-800 disabled:opacity-60 whitespace-nowrap dark:bg-indigo-600 dark:hover:bg-indigo-500"
            >
              {promotingId === topVariant?.id || promotingId === '__winner__' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowRight className="h-3.5 w-3.5" />
              )}
              Promote Winner to Studio
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={onNewScan}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            Edit batch
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            aria-label="Delete batch scan permanently"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/60"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      </div>

      {/* Winner Summary Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Top ranked variant</div>
          <div className="mt-1.5 truncate text-sm font-semibold text-slate-900 dark:text-slate-100" title={record.topVariantLabel}>
            {record.topVariantLabel}
          </div>
          <div className="mt-1 font-mono text-2xl font-semibold tabular-nums text-indigo-700 dark:text-indigo-400">
            {record.topScore} <span className="text-sm font-normal text-slate-400 dark:text-slate-500">/ 100</span>
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Score spread</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {record.scoreSpread} pts
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Gap between rank #1 and #{record.variantCount}</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Average ATS score</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {record.averageScore}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Across {record.variantCount} tested variants</div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Top must-have coverage</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {topMustCovered.matched} / {topMustCovered.total}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">Direct hits on winner</div>
        </div>
      </div>

      {/* Guardrail Notice if any injection was neutralized */}
      {(record.jobInjectionWarnings.length > 0 || flaggedVariants.length > 0) && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
          <div>
            <span className="font-semibold">Prompt injection neutralized: </span>
            {record.jobInjectionWarnings.length > 0 && 'Suspicious directive removed from target JD. '}
            {flaggedVariants.length > 0 &&
              `Ignored hidden instructions in ${flaggedVariants.map((v) => v.label).join(', ')} before ATS scoring.`}
          </div>
        </div>
      )}

      {/* Ranked Leaderboard Table */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Ranked leaderboard</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">Click any column to sort · Click a row for details</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('rank')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap dark:hover:text-slate-100"
                  >
                    Rank <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5">Variant</th>
                <th className="px-4 py-2.5">Source</th>
                <th className="px-4 py-2.5">Fit</th>
                <th className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('score')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap dark:hover:text-slate-100"
                  >
                    Score <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5 text-right whitespace-nowrap">vs #1</th>
                <th className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('keywords')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap dark:hover:text-slate-100"
                  >
                    Keywords <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('mustHave')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap dark:hover:text-slate-100"
                  >
                    Must-Have <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('structure')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap dark:hover:text-slate-100"
                  >
                    Struct <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('length')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap dark:hover:text-slate-100"
                  >
                    Len <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('dates')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 whitespace-nowrap dark:hover:text-slate-100"
                  >
                    Dates <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5 text-right whitespace-nowrap">Pages</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {sortedVariants.map((v) => (
                <tr
                  key={v.id}
                  onClick={() => setSelectedVariant(v)}
                  className="cursor-pointer transition-colors hover:bg-indigo-50/40 dark:hover:bg-indigo-950/35"
                >
                  <td className="px-4 py-2.5 font-mono text-xs font-semibold tabular-nums text-slate-700 whitespace-nowrap dark:text-slate-300">
                    #{v.rank}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900 dark:text-slate-100">{v.label}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {v.wordCount} words
                      {v.injectionWarnings.length > 0 ? ' · Injection stripped' : ''}
                      {v.wasTwoColumnOrTable ? ' · 2-col flattened' : ''}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap dark:text-slate-300">
                    {SOURCE_LABELS[v.sourceType]}
                  </td>
                  <td className={`px-4 py-2.5 text-xs font-semibold capitalize whitespace-nowrap ${fitColorClass(v.report.fitLevel)}`}>
                    {v.report.fitLevel}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-sm font-semibold tabular-nums text-slate-900 whitespace-nowrap dark:text-slate-100">
                    {v.report.score}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap dark:text-slate-400">
                    {v.deltaFromTop === 0 ? 'Top' : `${v.deltaFromTop}`}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap dark:text-slate-300">
                    {v.report.breakdown.keywordCoverage}/45
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap dark:text-slate-300">
                    {v.report.breakdown.mustHaveMatch}/25
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap dark:text-slate-300">
                    {v.report.breakdown.sectionStructure}/15
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap dark:text-slate-300">
                    {v.report.breakdown.lengthAndDensity}/10
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap dark:text-slate-300">
                    {v.report.breakdown.dateAndFormatConsistency}/5
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap dark:text-slate-300">
                    {v.report.estimatedPages}p
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Grouped 5-Dimension Bar Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">5-dimension ATS comparison</h3>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Compares earned points across all variants for every transparent ATS scoring dimension.
        </p>
        <div className="mt-4 h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1E293B' : '#E2E8F0'} />
              <XAxis dataKey="dimension" tick={{ fontSize: 12, fill: isDark ? '#94A3B8' : '#475569' }} />
              <YAxis tick={{ fontSize: 12, fill: isDark ? '#94A3B8' : '#475569' }} domain={[0, 45]} />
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
              {record.variants.map((v, idx) => (
                <Bar
                  key={v.id}
                  dataKey={`v${idx}`}
                  name={`#${v.rank} ${v.label.slice(0, 24)}`}
                  fill={BAR_COLORS[idx % BAR_COLORS.length]}
                  radius={[4, 4, 0, 0]}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Keyword Coverage Matrix */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Keyword coverage matrix ({filteredMatrix.length} of {record.keywordMatrix.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Direct hits, transferable skills, and honest gaps across all variants.
            </p>
          </div>
          <div className="inline-flex flex-wrap rounded-lg bg-slate-100 p-1 dark:bg-slate-800" role="group" aria-label="Keyword filter">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'must-have', label: 'Must-Have' },
                { id: 'nice-to-have', label: 'Nice-to-Have' },
                { id: 'missing-top', label: 'Missing in #1' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMatrixFilter(opt.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  matrixFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredMatrix.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No keywords match this filter. Switch back to &ldquo;All&rdquo; to inspect full coverage.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-medium text-slate-600 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th className="sticky left-0 z-10 bg-slate-50 px-4 py-2.5 whitespace-nowrap dark:bg-slate-800">Keyword</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Priority</th>
                  {record.variants.map((v) => (
                    <th key={v.id} className="min-w-[130px] px-3 py-2.5 font-mono whitespace-nowrap">
                      #{v.rank} {v.label.slice(0, 18)}
                      {v.label.length > 18 ? '…' : ''}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMatrix.map((row) => (
                  <tr key={row.keyword} className="group hover:bg-slate-50 dark:hover:bg-slate-800">
                    <td className="sticky left-0 z-10 bg-white px-4 py-2 font-medium text-slate-900 whitespace-nowrap group-hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-100 dark:group-hover:bg-slate-800">
                      {row.keyword}
                    </td>
                    <td className="px-3 py-2 text-slate-500 whitespace-nowrap dark:text-slate-400">
                      {row.priority === 'must-have' ? 'Must-have' : 'Nice-to-have'}
                    </td>
                    {record.variants.map((v) => {
                      const status = row.statuses[v.id] || 'missing';
                      return (
                        <td
                          key={v.id}
                          className={`px-3 py-2 font-mono whitespace-nowrap ${
                            status === 'matched'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : status === 'transferable'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {status === 'matched'
                            ? '✓ Matched'
                            : status === 'transferable'
                            ? '~ Transferable'
                            : '— Missing'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Collapsible Filtered Noise Words Disclosure */}
      <FilteredNoiseDisclosure items={record.filteredNoiseKeywords} />

      {/* Variant Detail Slide-over Drawer */}
      {selectedVariant && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <div className="fixed inset-0 bg-slate-900/30 dark:bg-black/60" onClick={() => setSelectedVariant(null)} />
          <div
            role="dialog"
            aria-label={`Details for ${selectedVariant.label}`}
            className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-xs font-medium text-indigo-700 dark:text-indigo-400">
                  Rank #{selectedVariant.rank} · {SOURCE_LABELS[selectedVariant.sourceType]}
                </p>
                <h3 className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">{selectedVariant.label}</h3>
              </div>
              <button
                type="button"
                aria-label="Close variant details"
                onClick={() => setSelectedVariant(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
              <div className="flex items-baseline justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
                <span className="text-slate-600 dark:text-slate-400">Overall ATS score</span>
                <span className="font-mono text-3xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {selectedVariant.report.score}
                  <span className="text-sm font-normal text-slate-400 dark:text-slate-500"> / 100</span>
                </span>
              </div>

              <div>
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Honest fit assessment</h4>
                <p className="mt-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                  {selectedVariant.report.honestFitNote}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 font-mono text-xs tabular-nums dark:border-slate-800">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Keywords</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">{selectedVariant.report.breakdown.keywordCoverage}/45</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Must-Have</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">{selectedVariant.report.breakdown.mustHaveMatch}/25</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Structure</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">{selectedVariant.report.breakdown.sectionStructure}/15</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Length</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">{selectedVariant.report.breakdown.lengthAndDensity}/10</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Dates</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">{selectedVariant.report.breakdown.dateAndFormatConsistency}/5</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Pages</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">{selectedVariant.report.estimatedPages}</span>
                </div>
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                <div>
                  <h4 className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">
                    Matched ({selectedVariant.report.matchedKeywords.length})
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {selectedVariant.report.matchedKeywords.join(', ') || 'None'}
                  </p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-amber-800 dark:text-amber-400">
                    Transferable ({selectedVariant.report.transferableKeywords.length})
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {selectedVariant.report.transferableKeywords.join(', ') || 'None'}
                  </p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-red-800 dark:text-red-400">
                    Missing ({selectedVariant.report.missingKeywords.length})
                  </h4>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {selectedVariant.report.missingKeywords.join(', ') || 'All JD keywords covered.'}
                  </p>
                </div>
              </div>

              {(selectedVariant.report.warnings.length > 0 || selectedVariant.injectionWarnings.length > 0) && (
                <div className="space-y-1.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <h4 className="text-xs font-semibold text-amber-800 dark:text-amber-400">Warnings &amp; notes</h4>
                  <ul className="list-disc space-y-1 pl-4 text-xs text-slate-600 dark:text-slate-300">
                    {selectedVariant.injectionWarnings.map((w, i) => (
                      <li key={`inj-${i}`}>{w}</li>
                    ))}
                    {selectedVariant.report.warnings.map((w, i) => (
                      <li key={`warn-${i}`}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {onPromoteVariant && (
              <div className="border-t border-slate-200 p-4 dark:border-slate-800">
                <button
                  type="button"
                  disabled={promotingId !== null}
                  onClick={() => handlePromote(selectedVariant.id)}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-800 disabled:opacity-60 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                >
                  {promotingId === selectedVariant.id ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Promoting to Studio...
                    </>
                  ) : (
                    <>
                      <ArrowRight className="h-4 w-4" />
                      Open in Results Studio
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
