import { useId, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { NOISE_CATEGORY_LABELS, NOISE_CATEGORY_ORDER } from '../core/keywordFilter';
import type { FilteredNoiseCategory, FilteredNoiseKeyword } from '../core/schemas';

export function FilteredNoiseDisclosure({
  items,
}: {
  items?: FilteredNoiseKeyword[];
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  const safeItems = items ?? [];

  const grouped = useMemo(() => {
    const map = new Map<FilteredNoiseCategory, string[]>();
    for (const cat of NOISE_CATEGORY_ORDER) {
      map.set(cat, []);
    }
    for (const entry of safeItems) {
      const bucket = map.get(entry.category);
      if (bucket) bucket.push(entry.term);
    }
    return NOISE_CATEGORY_ORDER
      .map((cat) => ({
        category: cat,
        label: NOISE_CATEGORY_LABELS[cat],
        terms: map.get(cat) ?? [],
      }))
      .filter((g) => g.terms.length > 0);
  }, [safeItems]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-5 py-3 text-left text-xs transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-inset"
      >
        <span className="inline-flex min-w-0 items-center gap-2 font-medium text-slate-700">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          )}
          <span className="truncate">
            Filtered noise words{' '}
            <span className="font-mono font-normal tabular-nums text-slate-500">
              ({safeItems.length})
            </span>
          </span>
        </span>
        <span className="shrink-0 text-[11px] text-slate-500">
          {open ? 'Hide list' : 'Auto-removed'}
        </span>
      </button>

      {open && (
        <div
          id={panelId}
          className="border-t border-slate-100 px-5 py-3.5 text-xs"
        >
          {grouped.length === 0 ? (
            <p className="text-slate-500">
              No boilerplate or filler terms filtered.
            </p>
          ) : (
            <div className="space-y-2.5">
              {grouped.map((group) => (
                <div
                  key={group.category}
                  className="grid gap-1 sm:grid-cols-[190px_1fr] sm:items-baseline sm:gap-3"
                >
                  <div className="font-medium text-slate-700 whitespace-nowrap">
                    {group.label}{' '}
                    <span className="font-mono font-normal tabular-nums text-slate-400">
                      ({group.terms.length})
                    </span>
                  </div>
                  <p className="leading-relaxed text-slate-600 break-words">
                    {group.terms.join(' · ')}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
