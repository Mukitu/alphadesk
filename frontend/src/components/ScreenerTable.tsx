import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Info,
  Search,
  Sparkles,
} from 'lucide-react';
import { MiniSparkline } from './MiniSparkline';
import { ScoreBar } from './ScoreBar';
import { SignalBadge } from './SignalBadge';
import {
  cn,
  formatMarketCap,
  formatPercent,
  formatPrice,
  formatProbability,
  formatRelativeTime,
} from '../lib/format';
import type {
  SignalFilter,
  SortOrder,
  StockRecord,
  StockSortField,
} from '../types/stock';

interface ScreenerTableProps {
  stocks: StockRecord[];
  sectors: string[];
  loading: boolean;
  source: string;
  realtimeStatus: string;
  recentlyUpdated: Set<string>;
}

const SIGNAL_FILTERS: Array<{ value: SignalFilter; label: string }> = [
  { value: 'ALL', label: 'All Signals' },
  { value: 'STRONG BUY', label: 'Strong Buy' },
  { value: 'BUY', label: 'Buy' },
  { value: 'NEUTRAL', label: 'Neutral' },
  { value: 'SELL', label: 'Sell' },
];

export function ScreenerTable({
  stocks,
  sectors,
  loading,
  source,
  realtimeStatus,
  recentlyUpdated,
}: ScreenerTableProps) {
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [activeSector, setActiveSector] = useState<string>('ALL');
  const [activeSignal, setActiveSignal] = useState<SignalFilter>('ALL');
  const [sortBy, setSortBy] = useState<StockSortField>('confluence_score');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const handleSort = (field: StockSortField) => {
    if (sortBy === field) {
      setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(field);
      setSortOrder(field === 'ticker' ? 'asc' : 'desc');
    }
  };

  const filteredStocks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = stocks.filter((stock) => {
      if (activeSector !== 'ALL' && stock.sector !== activeSector) {
        return false;
      }

      if (activeSignal === 'STRONG BUY' && stock.signal_label !== 'STRONG BUY') {
        return false;
      }
      if (activeSignal === 'BUY' && stock.signal_label !== 'BUY') {
        return false;
      }
      if (activeSignal === 'NEUTRAL' && stock.signal_label !== 'HOLD') {
        return false;
      }
      if (
        activeSignal === 'SELL' &&
        stock.signal_label !== 'SELL' &&
        stock.signal_label !== 'STRONG SELL'
      ) {
        return false;
      }

      if (q) {
        const hay = `${stock.ticker} ${stock.company_name} ${stock.sector} ${stock.industry ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'ticker') {
        return sortOrder === 'asc'
          ? a.ticker.localeCompare(b.ticker)
          : b.ticker.localeCompare(a.ticker);
      }

      const av = a[sortBy];
      const bv = b[sortBy];
      if (av === null && bv === null) return a.ticker.localeCompare(b.ticker);
      if (av === null) return 1;
      if (bv === null) return -1;
      return sortOrder === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
    });
  }, [stocks, searchQuery, activeSector, activeSignal, sortBy, sortOrder]);

  const latestSync = useMemo(() => {
    const timestamps = stocks
      .map((s) => (s.updated_at ? new Date(s.updated_at).getTime() : 0))
      .filter((t) => t > 0);
    if (!timestamps.length) return null;
    return new Date(Math.max(...timestamps)).toISOString();
  }, [stocks]);

  const renderSortIcon = (field: StockSortField) => {
    if (sortBy !== field) {
      return <ArrowUpDown className="h-3 w-3 text-slate-300" />;
    }
    return sortOrder === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-indigo-600" />
    ) : (
      <ArrowDown className="h-3 w-3 text-indigo-600" />
    );
  };

  const isRealtimeLive = realtimeStatus === 'SUBSCRIBED';
  const showSyncHint = !loading && (source === 'universe_fallback' || !latestSync);

  return (
    <section
      id="screener"
      aria-label="Live Stock Screener"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8"
    >
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
        {/* Table Header */}
        <div className="border-b border-slate-200/80 px-5 py-5 sm:px-6">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 sm:text-xl">
                  US Equity Quant Screener
                </h2>
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium',
                    isRealtimeLive
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-slate-200 bg-slate-50 text-slate-600',
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      isRealtimeLive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400',
                    )}
                  />
                  {isRealtimeLive ? 'Realtime Live' : 'Universe Ready'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Showing{' '}
                <span className="tabular-nums-mono font-semibold text-slate-700">
                  {filteredStocks.length}
                </span>{' '}
                of{' '}
                <span className="tabular-nums-mono font-semibold text-slate-700">
                  {stocks.length}
                </span>{' '}
                tracked equities
                {latestSync ? ` · Updated ${formatRelativeTime(latestSync)}` : ''}
              </p>
            </div>

            {/* Search & Signal segmented filter */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter ticker or name..."
                  aria-label="Filter screener table"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15 sm:w-52"
                />
              </div>

              <div
                className="flex items-center gap-0.5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-0.5 no-scrollbar"
                role="tablist"
                aria-label="Filter by signal"
              >
                {SIGNAL_FILTERS.map((filter) => {
                  const active = activeSignal === filter.value;
                  return (
                    <button
                      key={filter.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveSignal(filter.value)}
                      className={cn(
                        'whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-all',
                        active
                          ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80'
                          : 'text-slate-600 hover:text-slate-900',
                      )}
                    >
                      {filter.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Sector Filter Chips */}
          <div className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveSector('ALL')}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors',
                activeSector === 'ALL'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900',
              )}
            >
              All Sectors
            </button>
            {sectors.map((sector) => {
              const active = activeSector === sector;
              return (
                <button
                  key={sector}
                  type="button"
                  onClick={() => setActiveSector(sector)}
                  className={cn(
                    'shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors',
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900',
                  )}
                >
                  {sector}
                </button>
              );
            })}
          </div>

          {showSyncHint && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-2.5 text-xs text-slate-600">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
              <p>
                Showing reference universe metadata. Run{' '}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-indigo-700 ring-1 ring-indigo-100">
                  python -m backend.ml.sync_to_supabase
                </code>{' '}
                to populate live prices, Confluence Scores, and XGBoost probabilities.
                You can still click any row to inspect its ticker route.
              </p>
            </div>
          )}
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 pl-5 pr-3 sm:pl-6">
                  <button
                    type="button"
                    onClick={() => handleSort('ticker')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    Asset {renderSortIcon('ticker')}
                  </button>
                </th>
                <th className="px-3 py-3 text-right">Price</th>
                <th className="px-3 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('change_percent')}
                    className="inline-flex items-center justify-end gap-1 hover:text-slate-900"
                  >
                    1D Change {renderSortIcon('change_percent')}
                  </button>
                </th>
                <th className="px-3 py-3">Regime</th>
                <th className="px-3 py-3">
                  <button
                    type="button"
                    onClick={() => handleSort('confluence_score')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    Confluence {renderSortIcon('confluence_score')}
                  </button>
                </th>
                <th className="px-3 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('ml_bullish_prob')}
                    className="inline-flex items-center justify-end gap-1 hover:text-slate-900"
                  >
                    <Sparkles className="h-3 w-3 text-indigo-500" />
                    ML Prob {renderSortIcon('ml_bullish_prob')}
                  </button>
                </th>
                <th className="px-3 py-3">Signal</th>
                <th className="px-3 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('market_cap')}
                    className="inline-flex items-center justify-end gap-1 hover:text-slate-900"
                  >
                    Mkt Cap {renderSortIcon('market_cap')}
                  </button>
                </th>
                <th className="py-3 pl-2 pr-5 sm:pr-6" aria-label="Action" />
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="py-3.5 pl-6 pr-3">
                      <div className="h-4 w-44 rounded bg-slate-100" />
                      <div className="mt-1.5 h-3 w-24 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="ml-auto h-4 w-16 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="ml-auto h-4 w-14 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-5 w-16 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-2.5 w-20 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="ml-auto h-4 w-12 rounded bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="h-5 w-20 rounded-full bg-slate-100" />
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="ml-auto h-4 w-14 rounded bg-slate-100" />
                    </td>
                    <td className="py-3.5 pr-6" />
                  </tr>
                ))
              ) : filteredStocks.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-14 text-center">
                    <p className="text-sm font-medium text-slate-700">
                      No equities match your current filters.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setActiveSector('ALL');
                        setActiveSignal('ALL');
                      }}
                      className="mt-3 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Reset Filters
                    </button>
                  </td>
                </tr>
              ) : (
                filteredStocks.map((stock) => {
                  const isUp = (stock.change_percent ?? 0) >= 0;
                  const isPulsing = recentlyUpdated.has(stock.ticker);
                  return (
                    <tr
                      key={stock.ticker}
                      onClick={() => navigate(`/stock/${encodeURIComponent(stock.ticker)}`)}
                      className={cn(
                        'group cursor-pointer transition-colors hover:bg-slate-50/90',
                        isPulsing && 'animate-pulse-row',
                      )}
                    >
                      <td className="py-3.5 pl-5 pr-3 sm:pl-6">
                        <div className="flex items-center gap-3">
                          <span className="tabular-nums-mono inline-flex h-8 w-14 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-900 transition-colors group-hover:border-indigo-200 group-hover:bg-indigo-50/60 group-hover:text-indigo-700">
                            {stock.ticker}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-slate-900 group-hover:text-indigo-700">
                              {stock.company_name}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              {stock.sector}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 text-right">
                        <span className="tabular-nums-mono text-[13px] font-semibold text-slate-900">
                          {formatPrice(stock.current_price)}
                        </span>
                      </td>

                      <td className="px-3 py-3.5 text-right">
                        {stock.change_percent !== null ? (
                          <span
                            className={cn(
                              'tabular-nums-mono inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold',
                              isUp
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-red-50 text-red-700',
                            )}
                          >
                            {formatPercent(stock.change_percent)}
                          </span>
                        ) : (
                          <span className="tabular-nums-mono text-xs text-slate-400">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3.5">
                        <MiniSparkline
                          ticker={stock.ticker}
                          currentPrice={stock.current_price}
                          changePercent={stock.change_percent}
                          indicators={stock.indicators_json}
                        />
                      </td>

                      <td className="px-3 py-3.5">
                        <ScoreBar score={stock.confluence_score} />
                      </td>

                      <td className="px-3 py-3.5 text-right">
                        {stock.ml_bullish_prob !== null ? (
                          <span
                            className={cn(
                              'tabular-nums-mono text-[13px] font-semibold',
                              stock.ml_bullish_prob >= 0.6
                                ? 'text-indigo-700'
                                : stock.ml_bullish_prob >= 0.45
                                  ? 'text-slate-700'
                                  : 'text-slate-500',
                            )}
                          >
                            {formatProbability(stock.ml_bullish_prob)}
                          </span>
                        ) : (
                          <span className="tabular-nums-mono text-xs text-slate-400">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3.5">
                        <SignalBadge signal={stock.signal_label} />
                      </td>

                      <td className="px-3 py-3.5 text-right">
                        <span className="tabular-nums-mono text-xs font-medium text-slate-600">
                          {formatMarketCap(stock.market_cap)}
                        </span>
                      </td>

                      <td className="py-3.5 pl-2 pr-5 text-right sm:pr-6">
                        <ChevronRight className="ml-auto h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-indigo-600" />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
