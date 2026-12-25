import { Activity, ArrowUpRight, Layers, TrendingUp } from 'lucide-react';
import { cn } from '../lib/format';
import type { SignalFilter, StockRecord } from '../types/stock';

interface MarketSummaryStripProps {
  stocks: StockRecord[];
  activeSignal: SignalFilter;
  onSelectSignal: (filter: SignalFilter) => void;
}

export function MarketSummaryStrip({
  stocks,
  activeSignal,
  onSelectSignal,
}: MarketSummaryStripProps) {
  const analyzedStocks = stocks.filter((s) => s.confluence_score !== null);
  const totalCount = stocks.length;
  const scoredCount = analyzedStocks.length || totalCount;

  const bullishCount = stocks.filter(
    (s) => s.signal_label === 'STRONG BUY' || s.signal_label === 'BUY',
  ).length;
  const bullishPct =
    analyzedStocks.length > 0
      ? Math.round((bullishCount / analyzedStocks.length) * 100)
      : 0;

  const avgScore =
    analyzedStocks.length > 0
      ? Math.round(
          analyzedStocks.reduce((acc, s) => acc + (s.confluence_score ?? 0), 0) /
            analyzedStocks.length,
        )
      : null;

  const handleCardClick = (filter: SignalFilter) => {
    onSelectSignal(filter);
    const el = document.getElementById('screener');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <section
      aria-label="Market Summary Metrics"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8"
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {/* Card 1: Analyzed Equities */}
        <button
          type="button"
          onClick={() => handleCardClick('ALL')}
          className={cn(
            'group relative rounded-2xl border bg-white p-5 text-left shadow-card transition-all hover:border-slate-300 hover:shadow-elevated',
            activeSignal === 'ALL'
              ? 'border-slate-300 ring-1 ring-slate-200/80'
              : 'border-slate-200/90',
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Analyzed Equities
            </p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-slate-100 text-slate-700">
              <Layers className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span className="tabular-nums-mono text-3xl font-bold tracking-tight text-slate-900">
              {totalCount}
            </span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-400 transition group-hover:text-slate-700">
              View all
              <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {scoredCount} scored live
          </p>
        </button>

        {/* Card 2: Bullish Signals (Clickable Filter) */}
        <button
          type="button"
          onClick={() => handleCardClick('BULLISH')}
          className={cn(
            'group relative rounded-2xl border bg-white p-5 text-left shadow-card transition-all hover:border-emerald-300 hover:shadow-elevated',
            activeSignal === 'BULLISH'
              ? 'border-emerald-400 ring-2 ring-emerald-500/15'
              : 'border-slate-200/90',
          )}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Bullish Signals
            </p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-200/80 bg-emerald-50 text-emerald-700">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between">
            <span
              className={cn(
                'tabular-nums-mono text-3xl font-bold tracking-tight',
                analyzedStocks.length > 0 ? 'text-emerald-700' : 'text-slate-400',
              )}
            >
              {analyzedStocks.length > 0 ? bullishCount : '—'}
            </span>
            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-600 transition group-hover:text-emerald-700">
              Filter bullish
              <ArrowUpRight className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            {analyzedStocks.length > 0
              ? `${bullishPct}% Strong Buy / Buy`
              : 'Sync pipeline to populate'}
          </p>
        </button>

        {/* Card 3: Avg Confluence Score */}
        <div className="relative rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Avg Confluence Score
            </p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50 text-indigo-700">
              <Activity className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span
              className={cn(
                'tabular-nums-mono text-3xl font-bold tracking-tight',
                avgScore !== null ? 'text-slate-900' : 'text-slate-400',
              )}
            >
              {avgScore !== null ? avgScore : '—'}
            </span>
            {avgScore !== null && (
              <span className="tabular-nums-mono text-sm font-medium text-slate-400">
                / 100
              </span>
            )}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            Updated across {totalCount} equities
          </p>
        </div>
      </div>
    </section>
  );
}
