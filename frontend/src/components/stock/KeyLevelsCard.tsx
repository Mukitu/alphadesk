import { Target } from 'lucide-react';
import { cn, formatPercent, formatPrice } from '../../lib/format';
import type { StockLevels } from '../../types/stock';

interface KeyLevelsCardProps {
  currentPrice: number;
  levels: StockLevels;
}

export function KeyLevelsCard({ currentPrice, levels }: KeyLevelsCardProps) {
  const rows = [
    { key: 'R2', label: 'Resistance R2', price: levels.resistance_r2, tone: 'bear' as const },
    { key: 'R1', label: 'Resistance R1', price: levels.resistance_r1, tone: 'bear' as const },
    { key: 'PP', label: 'Pivot Point', price: levels.pivot_point, tone: 'pivot' as const },
    { key: 'S1', label: 'Support S1', price: levels.support_s1, tone: 'bull' as const },
    { key: 'S2', label: 'Support S2', price: levels.support_s2, tone: 'bull' as const },
  ];

  // Visual horizontal range between S2 and R2
  const lowBound = Math.min(levels.support_s2, currentPrice) * 0.995;
  const highBound = Math.max(levels.resistance_r2, currentPrice) * 1.005;
  const span = Math.max(highBound - lowBound, 0.01);
  const pricePosPct = Math.max(2, Math.min(98, ((currentPrice - lowBound) / span) * 100));
  const pivotPosPct = Math.max(2, Math.min(98, ((levels.pivot_point - lowBound) / span) * 100));

  return (
    <div className="flex h-full flex-col rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card sm:p-6">
      <div className="flex items-center justify-between border-b border-slate-100 pb-4">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            Key Price Levels
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Classic floor pivots (prior session)
          </p>
        </div>
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
          <Target className="h-4 w-4" />
        </span>
      </div>

      {/* Visual Price Ladder */}
      <div className="mt-5">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span className="tabular-nums-mono text-emerald-700">
            S2 {formatPrice(levels.support_s2)}
          </span>
          <span className="tabular-nums-mono text-red-700">
            R2 {formatPrice(levels.resistance_r2)}
          </span>
        </div>
        <div className="relative mt-2 h-2.5 w-full rounded-full bg-gradient-to-r from-emerald-100 via-slate-100 to-red-100 ring-1 ring-inset ring-slate-200/70">
          {/* Pivot tick */}
          <div
            className="absolute top-0 h-full w-0.5 bg-slate-500"
            style={{ left: `${pivotPosPct}%` }}
            title={`Pivot ${formatPrice(levels.pivot_point)}`}
          />
          {/* Current price dot */}
          <div
            className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-slate-900 shadow-sm ring-1 ring-slate-900/20"
            style={{ left: `${pricePosPct}%` }}
            title={`Current ${formatPrice(currentPrice)}`}
          />
        </div>
        <p className="mt-2 text-center text-[11px] text-slate-500">
          Spot{' '}
          <span className="tabular-nums-mono font-semibold text-slate-900">
            {formatPrice(currentPrice)}
          </span>{' '}
          {currentPrice >= levels.pivot_point ? 'above' : 'below'} Pivot
        </p>
      </div>

      {/* Levels Table */}
      <div className="mt-5 flex-1 divide-y divide-slate-100">
        {rows.map((row) => {
          const distPct =
            currentPrice > 0 ? ((row.price - currentPrice) / currentPrice) * 100 : 0;
          return (
            <div
              key={row.key}
              className={cn(
                'flex items-center justify-between py-2.5',
                row.tone === 'pivot' && 'rounded-lg bg-slate-50/90 px-2.5 -mx-2.5',
              )}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className={cn(
                    'tabular-nums-mono inline-flex w-8 items-center justify-center rounded border px-1 py-0.5 text-[10px] font-bold',
                    row.tone === 'bear' && 'border-red-200 bg-red-50 text-red-700',
                    row.tone === 'bull' && 'border-emerald-200 bg-emerald-50 text-emerald-700',
                    row.tone === 'pivot' && 'border-slate-300 bg-white text-slate-700',
                  )}
                >
                  {row.key}
                </span>
                <span className="text-[13px] font-medium text-slate-700">
                  {row.label}
                </span>
              </div>

              <div className="text-right">
                <p className="tabular-nums-mono text-[13px] font-semibold text-slate-900">
                  {formatPrice(row.price)}
                </p>
                <p
                  className={cn(
                    'tabular-nums-mono text-[10px] font-medium',
                    distPct >= 0 ? 'text-emerald-600' : 'text-red-600',
                  )}
                >
                  {formatPercent(distPct)}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
