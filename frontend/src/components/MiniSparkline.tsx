import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import type { TechnicalIndicators } from '../types/stock';

interface MiniSparklineProps {
  ticker: string;
  currentPrice: number | null;
  changePercent: number | null;
  indicators?: TechnicalIndicators;
}

/**
 * Renders a compact Recharts trend curve anchored strictly to real technical
 * regime levels (SMA200 -> EMA50 -> EMA20 -> Pivot -> Current Price).
 * Returns a neutral flat placeholder when price data has not yet been synced.
 */
export function MiniSparkline({
  ticker,
  currentPrice,
  changePercent,
  indicators,
}: MiniSparklineProps) {
  if (currentPrice === null || !Number.isFinite(currentPrice)) {
    return (
      <div className="flex h-7 w-[76px] items-center justify-center" aria-hidden="true">
        <div className="h-[1px] w-full rounded bg-slate-200" />
      </div>
    );
  }

  const pts: number[] = [
    indicators?.sma_200,
    indicators?.ema_200,
    indicators?.sma_50,
    indicators?.ema_50,
    indicators?.ema_20,
    indicators?.pivot_point,
    currentPrice,
  ].filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0);

  // If moving averages are absent, construct a 2-point real session delta line.
  const chartData =
    pts.length >= 3
      ? pts.map((value, idx) => ({ idx, value }))
      : [
          {
            idx: 0,
            value:
              changePercent !== null && Number.isFinite(changePercent)
                ? currentPrice / (1 + changePercent / 100)
                : currentPrice,
          },
          { idx: 1, value: currentPrice },
        ];

  const isPositive =
    chartData[chartData.length - 1].value >= chartData[0].value;
  const stroke = isPositive ? '#059669' : '#DC2626';
  const gradId = `spark-${ticker.replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <div className="h-7 w-[76px]" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 2, right: 1, bottom: 2, left: 1 }}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.18} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke={stroke}
            strokeWidth={1.6}
            fill={`url(#${gradId})`}
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
