import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  NOISE_CATEGORY_LABELS,
  NOISE_CATEGORY_ORDER,
  getNoiseFilterReason,
} from '../core/keywordFilter';
import type { FilteredNoiseCategory, FilteredNoiseKeyword } from '../core/schemas';

interface ActiveTooltip {
  entry: FilteredNoiseKeyword;
  triggerRect: DOMRect;
  key: string;
}

export function FilteredNoiseDisclosure({
  items,
}: {
  items?: FilteredNoiseKeyword[];
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<ActiveTooltip | null>(null);
  const [rendered, setRendered] = useState<ActiveTooltip | null>(null);
  const [visible, setVisible] = useState(false);

  const panelId = useId();
  const tooltipId = useId();
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const arrowRef = useRef<HTMLSpanElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const safeItems = items ?? [];

  const grouped = useMemo(() => {
    const map = new Map<FilteredNoiseCategory, FilteredNoiseKeyword[]>();
    for (const cat of NOISE_CATEGORY_ORDER) {
      map.set(cat, []);
    }
    for (const entry of safeItems) {
      const bucket = map.get(entry.category);
      if (bucket) bucket.push(entry);
    }
    return NOISE_CATEGORY_ORDER
      .map((cat) => ({
        category: cat,
        label: NOISE_CATEGORY_LABELS[cat],
        entries: map.get(cat) ?? [],
      }))
      .filter((g) => g.entries.length > 0);
  }, [safeItems]);

  function showTooltip(entry: FilteredNoiseKeyword, key: string, target: HTMLElement) {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    const next: ActiveTooltip = {
      entry,
      key,
      triggerRect: target.getBoundingClientRect(),
    };
    setActive(next);
    setRendered(next);
    requestAnimationFrame(() => setVisible(true));
  }

  function scheduleHideTooltip(immediate = false) {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (immediate) {
      setVisible(false);
      setActive(null);
      return;
    }
    hideTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      setActive(null);
      hideTimerRef.current = null;
    }, 90);
  }

  // Dismiss tooltip on Escape, scroll, or window resize so it never floats detached.
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') scheduleHideTooltip(true);
    };
    const onDismiss = () => scheduleHideTooltip(true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onDismiss, { passive: true, capture: true });
    window.addEventListener('resize', onDismiss, { passive: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onDismiss, true);
      window.removeEventListener('resize', onDismiss);
    };
  }, [active]);

  useEffect(() => {
    if (!open) scheduleHideTooltip(true);
  }, [open]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  // Compute clamped viewport coordinates via DOM ref so tooltips never clip
  // on left/right edges or small mobile screens.
  useLayoutEffect(() => {
    const tip = tooltipRef.current;
    const arrow = arrowRef.current;
    if (!tip || !rendered) return;

    const margin = 12;
    const gap = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const tipRect = tip.getBoundingClientRect();
    const anchor = rendered.triggerRect;

    const anchorCenterX = anchor.left + anchor.width / 2;
    const rawLeft = anchorCenterX - tipRect.width / 2;
    const clampedLeft = Math.max(margin, Math.min(rawLeft, vw - tipRect.width - margin));

    const fitsAbove = anchor.top - tipRect.height - gap >= margin;
    const top = fitsAbove
      ? anchor.top - tipRect.height - gap
      : Math.min(anchor.bottom + gap, vh - tipRect.height - margin);

    tip.style.left = `${Math.round(clampedLeft)}px`;
    tip.style.top = `${Math.round(top)}px`;

    if (arrow) {
      const arrowX = Math.max(12, Math.min(anchorCenterX - clampedLeft, tipRect.width - 12));
      arrow.style.left = `${Math.round(arrowX - 4)}px`;
      if (fitsAbove) {
        arrow.style.top = '';
        arrow.style.bottom = '-4px';
      } else {
        arrow.style.bottom = '';
        arrow.style.top = '-4px';
      }
    }
  }, [rendered, visible]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-5 py-3 text-left text-xs transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-inset dark:hover:bg-slate-800/70 dark:focus-visible:ring-indigo-400"
      >
        <span className="inline-flex min-w-0 items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          )}
          <span className="truncate">
            Filtered noise words{' '}
            <span className="font-mono font-normal tabular-nums text-slate-500 dark:text-slate-400">
              ({safeItems.length})
            </span>
          </span>
        </span>
        <span className="shrink-0 text-[11px] text-slate-500 dark:text-slate-400">
          {open ? 'Hide list' : 'Auto-removed'}
        </span>
      </button>

      {open && (
        <div
          id={panelId}
          className="border-t border-slate-100 px-5 py-3.5 text-xs dark:border-slate-800"
        >
          {grouped.length === 0 ? (
            <p className="text-slate-500 dark:text-slate-400">
              No boilerplate or filler terms filtered.
            </p>
          ) : (
            <div className="space-y-2.5">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Hover or focus any term to see why it was filtered automatically.
              </p>
              {grouped.map((group) => (
                <div
                  key={group.category}
                  className="grid gap-1 sm:grid-cols-[190px_1fr] sm:items-baseline sm:gap-3"
                >
                  <div className="font-medium text-slate-700 whitespace-nowrap dark:text-slate-200">
                    {group.label}{' '}
                    <span className="font-mono font-normal tabular-nums text-slate-400 dark:text-slate-500">
                      ({group.entries.length})
                    </span>
                  </div>
                  <p className="leading-relaxed text-slate-600 break-words dark:text-slate-300">
                    {group.entries.map((entry, idx) => {
                      const key = `${group.category}-${entry.term}`;
                      const isCurrent = active?.key === key;
                      const isLast = idx === group.entries.length - 1;
                      return (
                        <Fragment key={key}>
                          <span className="inline-flex items-baseline">
                            <button
                              type="button"
                              aria-describedby={isCurrent ? tooltipId : undefined}
                              onMouseEnter={(e) => showTooltip(entry, key, e.currentTarget)}
                              onMouseLeave={() => scheduleHideTooltip(false)}
                              onFocus={(e) => showTooltip(entry, key, e.currentTarget)}
                              onBlur={() => scheduleHideTooltip(true)}
                              onClick={(e) => {
                                if (isCurrent) {
                                  scheduleHideTooltip(true);
                                } else {
                                  showTooltip(entry, key, e.currentTarget);
                                }
                              }}
                              className={`inline cursor-help rounded-sm text-left underline decoration-dotted underline-offset-[3px] transition-colors duration-150 focus:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500 ${
                                isCurrent
                                  ? 'text-indigo-700 decoration-indigo-400 dark:text-indigo-300 dark:decoration-indigo-400'
                                  : 'text-slate-600 decoration-slate-300 hover:text-indigo-700 hover:decoration-indigo-400 dark:text-slate-300 dark:decoration-slate-600 dark:hover:text-indigo-300 dark:hover:decoration-indigo-400'
                              }`}
                            >
                              {entry.term}
                            </button>
                            {!isLast && (
                              <span className="mx-1.5 select-none text-slate-300 dark:text-slate-600" aria-hidden="true">
                                ·
                              </span>
                            )}
                          </span>
                          {!isLast && ' '}
                        </Fragment>
                      );
                    })}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {rendered && (
        <div
          ref={tooltipRef}
          id={tooltipId}
          role="tooltip"
          className={`pointer-events-none fixed z-50 w-64 max-w-[calc(100vw-24px)] rounded-lg bg-slate-900 px-3 py-2 text-white shadow-lg ring-1 ring-slate-900/10 transition-[opacity,transform] duration-150 ease-out dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700 ${
            visible ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'
          }`}
        >
          <div className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="truncate font-semibold text-white dark:text-slate-100">{rendered.entry.term}</span>
            <span className="shrink-0 font-medium text-indigo-300">
              {NOISE_CATEGORY_LABELS[rendered.entry.category]}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-slate-200 dark:text-slate-300">
            {getNoiseFilterReason(rendered.entry)}
          </p>
          <span
            ref={arrowRef}
            aria-hidden="true"
            className="absolute h-2 w-2 rotate-45 bg-slate-900 dark:bg-slate-800"
          />
        </div>
      )}
    </div>
  );
}
