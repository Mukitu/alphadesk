import { Activity, Cpu, Layers, TrendingUp } from 'lucide-react';
import { cn } from '../lib/format';
import type { HealthResponse, StockRecord } from '../types/stock';

interface MarketSummaryStripProps {
  stocks: StockRecord[];
  health: HealthResponse | null;
  realtimeStatus: string;
}

export function MarketSummaryStrip({
  stocks,
  health,
  realtimeStatus,
}: MarketSummaryStripProps) {
  const analyzedStocks = stocks.filter((s) => s.confluence_score !== null);
  const totalCount = stocks.length || health?.universe_size || 50;
  const bullishCount = stocks.filter(
    (s) => s.signal_label === 'STRONG BUY' || s.signal_label === 'BUY',
  ).length;

  const avgScore =
    analyzedStocks.length > 0
      ? Math.round(
          analyzedStocks.reduce((acc, s) => acc + (s.confluence_score ?? 0), 0) /
            analyzedStocks.length,
        )
      : null;

  const modelVersion = health?.model?.version
    ? `v${health.model.version}`
    : health?.model?.loaded
      ? 'XGBoost'
      : 'v1.0.0';

  const modelSublabel = health?.model?.loaded
    ? health.model.metrics?.roc_auc
      ? `AUC ${health.model.metrics.roc_auc.toFixed(3)} · Active`
      : 'XGBoost Loaded'
    : 'Awaiting training';

  const isLive = realtimeStatus === 'SUBSCRIBED';

  const metrics = [
    {
      label: 'Analyzed Equities',
      value: String(totalCount),
      sublabel:
        analyzedStocks.length > 0
          ? `${analyzedStocks.length} scored live`
          : 'Top 50 liquid US tickers',
      icon: Layers,
      accent: 'text-slate-700 bg-slate-100 border-slate-200/80',
    },
    {
      label: 'Bullish Signals',
      value: analyzedStocks.length > 0 ? String(bullishCount) : '—',
      sublabel:
        analyzedStocks.length > 0
          ? `${Math.round((bullishCount / analyzedStocks.length) * 100)}% Strong Buy / Buy`
          : 'Sync pipeline to populate',
      icon: TrendingUp,
      accent: 'text-emerald-700 bg-emerald-50 border-emerald-200/80',
      valueColor: analyzedStocks.length > 0 ? 'text-emerald-700' : 'text-slate-400',
    },
    {
      label: 'Avg Confluence Score',
      value: avgScore !== null ? `${avgScore}` : '—',
      suffix: avgScore !== null ? '/100' : '',
      sublabel: isLive ? 'Supabase Realtime active' : '20-indicator composite',
      icon: Activity,
      accent: 'text-slate-700 bg-slate-100 border-slate-200/80',
      valueColor: avgScore !== null ? 'text-slate-900' : 'text-slate-400',
    },
    {
      label: 'ML Model Version',
      value: modelVersion,
      sublabel: modelSublabel,
      icon: Cpu,
      accent: 'text-indigo-700 bg-indigo-50 border-indigo-200/80',
      valueColor: 'text-indigo-700',
    },
  ];

  return (
    <section
      aria-label="Market Summary Metrics"
      className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8"
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div
              key={metric.label}
              className="group relative rounded-xl border border-slate-200/90 bg-white p-5 shadow-card transition-colors hover:border-slate-300"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
                  {metric.label}
                </p>
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                    metric.accent,
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span
                  className={cn(
                    'tabular-nums-mono text-2xl font-bold tracking-tight',
                    metric.valueColor ?? 'text-slate-900',
                  )}
                >
                  {metric.value}
                </span>
                {metric.suffix && (
                  <span className="tabular-nums-mono text-sm font-medium text-slate-400">
                    {metric.suffix}
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">{metric.sublabel}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
