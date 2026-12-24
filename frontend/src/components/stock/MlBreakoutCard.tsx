import { Activity, BrainCircuit, CheckCircle2, Info } from 'lucide-react';
import { cn } from '../../lib/format';
import type { ConfluenceBreakdown, ModelMetrics } from '../../types/stock';

interface MlBreakoutCardProps {
  ticker: string;
  mlBullishProb: number | null;
  confluenceScore: number;
  breakdown: ConfluenceBreakdown;
  modelLoaded: boolean;
  modelMetrics?: ModelMetrics | null;
  modelVersion?: string | null;
}

const PILLARS: Array<{ key: keyof ConfluenceBreakdown; label: string; max: number }> = [
  { key: 'trend', label: 'Trend Alignment', max: 30 },
  { key: 'momentum', label: 'Momentum & Oscillators', max: 25 },
  { key: 'structure', label: 'Volatility & Structure', max: 20 },
  { key: 'strength', label: 'Trend Strength (ADX)', max: 15 },
  { key: 'volume', label: 'Volume Conviction', max: 10 },
];

export function MlBreakoutCard({
  ticker,
  mlBullishProb,
  confluenceScore,
  breakdown,
  modelLoaded,
  modelMetrics,
  modelVersion,
}: MlBreakoutCardProps) {
  const probPct =
    mlBullishProb !== null && Number.isFinite(mlBullishProb)
      ? Math.max(0, Math.min(100, mlBullishProb * 100))
      : null;

  // Semicircular SVG arc math
  const radius = 78;
  const circumference = Math.PI * radius;
  const gaugeFill = probPct !== null ? (probPct / 100) * circumference : 0;

  const gaugeColor =
    probPct === null
      ? '#94A3B8'
      : probPct >= 62
        ? '#059669'
        : probPct >= 45
          ? '#4F46E5'
          : '#DC2626';

  const stance =
    probPct === null
      ? 'Awaiting Model'
      : probPct >= 65
        ? 'High Breakout Bias'
        : probPct >= 50
          ? 'Moderately Bullish'
          : probPct >= 38
            ? 'Balanced / Neutral'
            : 'Low Breakout Odds';

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* ML Probability Gauge */}
      <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card lg:col-span-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
              <BrainCircuit className="h-3 w-3" />
              XGBoost {modelVersion ? `v${modelVersion}` : 'Classifier'}
            </div>
            <h3 className="mt-2 font-display text-lg font-bold text-slate-900">
              ML Breakout Probability
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Odds of {ticker} gaining ≥ +3.0% within next 5 trading days
            </p>
          </div>
        </div>

        <div className="my-4 flex flex-col items-center">
          <div className="relative h-[126px] w-[220px]">
            <svg viewBox="0 0 220 126" className="h-full w-full overflow-visible">
              {/* Background track */}
              <path
                d="M 32 108 A 78 78 0 0 1 188 108"
                fill="none"
                stroke="#E2E8F0"
                strokeWidth="16"
                strokeLinecap="round"
              />
              {/* Active arc */}
              {probPct !== null && (
                <path
                  d="M 32 108 A 78 78 0 0 1 188 108"
                  fill="none"
                  stroke={gaugeColor}
                  strokeWidth="16"
                  strokeLinecap="round"
                  strokeDasharray={`${gaugeFill} ${circumference}`}
                />
              )}
            </svg>
            <div className="absolute inset-x-0 bottom-2 text-center">
              <p
                className="tabular-nums-mono text-4xl font-bold tracking-tight"
                style={{ color: gaugeColor }}
              >
                {probPct !== null ? `${probPct.toFixed(1)}%` : '—'}
              </p>
              <p className="mt-0.5 text-xs font-semibold text-slate-600">{stance}</p>
            </div>
          </div>
        </div>

        {/* Model Accuracy Context */}
        <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
          {modelLoaded && modelMetrics ? (
            <div className="grid grid-cols-3 divide-x divide-slate-200 text-center">
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                  Accuracy
                </p>
                <p className="tabular-nums-mono mt-0.5 text-sm font-bold text-slate-900">
                  {(modelMetrics.accuracy * 100).toFixed(1)}%
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                  ROC-AUC
                </p>
                <p className="tabular-nums-mono mt-0.5 text-sm font-bold text-indigo-700">
                  {modelMetrics.roc_auc.toFixed(3)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
                  Precision
                </p>
                <p className="tabular-nums-mono mt-0.5 text-sm font-bold text-slate-900">
                  {(modelMetrics.precision * 100).toFixed(1)}%
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2 text-xs text-slate-600">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-500" />
              <span>
                {modelLoaded
                  ? 'Strict TimeSeriesSplit model active with 5-day embargo gap.'
                  : 'Run `python -m backend.ml.train_model` to load live XGBoost breakout probabilities.'}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Confluence Score Breakdown */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card lg:col-span-7">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
              <Activity className="h-3.5 w-3.5 text-indigo-600" />
              Deterministic Composite
            </div>
            <h3 className="mt-1 font-display text-lg font-bold text-slate-900">
              Confluence Score Breakdown
            </h3>
          </div>
          <div className="flex items-baseline gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2">
            <span
              className={cn(
                'tabular-nums-mono text-2xl font-bold',
                confluenceScore >= 65
                  ? 'text-emerald-700'
                  : confluenceScore >= 45
                    ? 'text-slate-900'
                    : 'text-red-600',
              )}
            >
              {confluenceScore}
            </span>
            <span className="tabular-nums-mono text-xs font-semibold text-slate-400">
              /100
            </span>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {PILLARS.map((pillar) => {
            const val = breakdown?.[pillar.key] ?? 0;
            const pct = Math.max(0, Math.min(100, (val / pillar.max) * 100));
            const barClass =
              pct >= 68
                ? 'bg-emerald-600'
                : pct >= 45
                  ? 'bg-indigo-600'
                  : 'bg-red-500';
            return (
              <div key={pillar.key}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{pillar.label}</span>
                  <span className="tabular-nums-mono font-semibold text-slate-900">
                    {val.toFixed(1)}{' '}
                    <span className="font-normal text-slate-400">/ {pillar.max}</span>
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200/60">
                  <div
                    className={cn('h-full rounded-full transition-all duration-300', barClass)}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3.5 py-2.5 text-xs text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          <span>
            Evaluated on completed daily candles using zero-lookahead rolling
            windows across 20 quantitative indicators.
          </span>
        </div>
      </div>
    </div>
  );
}
