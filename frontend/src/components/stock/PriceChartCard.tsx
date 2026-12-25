import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CandlestickChart, LineChart as LineChartIcon } from 'lucide-react';
import { cn, formatPrice, formatVolume } from '../../lib/format';
import type { ChartPeriod, OHLCVPoint } from '../../types/stock';

interface PriceChartCardProps {
  ticker: string;
  ohlcv: OHLCVPoint[];
  period: ChartPeriod;
  onPeriodChange: (period: ChartPeriod) => void;
  isLoadingPeriod: boolean;
  isPositive: boolean;
}

type ChartMode = 'candles' | 'line';

interface CandleDatum extends OHLCVPoint {
  candleRange: [number, number] | null;
}

const PERIODS: Array<{ value: ChartPeriod; label: string }> = [
  { value: '1d', label: '1D' },
  { value: '1mo', label: '1M' },
  { value: '3mo', label: '3M' },
  { value: '6mo', label: '6M' },
  { value: '1y', label: '1Y' },
  { value: '2y', label: '2Y' },
];

interface TooltipPayloadItem {
  payload?: CandleDatum;
}

interface CandleShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: CandleDatum;
}

/**
 * Custom Recharts shape rendering an institutional OHLC candlestick
 * scaled proportionally inside the bar's [low, high] bounding box.
 */
function CandlestickShape({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  payload,
}: CandleShapeProps) {
  if (!payload) return null;
  const open = payload.open;
  const high = payload.high;
  const low = payload.low;
  const close = payload.close;
  if (
    open === null ||
    high === null ||
    low === null ||
    close === null ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close)
  ) {
    return null;
  }

  const bullish = close >= open;
  const color = bullish ? '#10b981' : '#ef4444';
  const range = high - low;
  const centerX = x + width / 2;
  const bodyWidth = Math.max(2, Math.min(width * 0.72, 10));
  const bodyX = centerX - bodyWidth / 2;

  if (range <= 0 || height <= 0) {
    return (
      <g>
        <line
          x1={bodyX}
          y1={y}
          x2={bodyX + bodyWidth}
          y2={y}
          stroke={color}
          strokeWidth={1.6}
        />
      </g>
    );
  }

  const bodyTopVal = Math.max(open, close);
  const bodyBottomVal = Math.min(open, close);
  const bodyY = y + ((high - bodyTopVal) / range) * height;
  const rawBodyH = ((bodyTopVal - bodyBottomVal) / range) * height;
  const bodyH = Math.max(1.5, rawBodyH);

  return (
    <g>
      <line
        x1={centerX}
        y1={y}
        x2={centerX}
        y2={y + height}
        stroke={color}
        strokeWidth={1.2}
      />
      <rect
        x={bodyX}
        y={bodyY}
        width={bodyWidth}
        height={bodyH}
        rx={0.6}
        fill={color}
        stroke={color}
        strokeWidth={0.5}
      />
    </g>
  );
}

function CustomTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
}) {
  if (!active || !payload || !payload.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const isIntraday = Boolean(label && (label.includes(' ') || label.includes('T')));
  const formattedDate = label
    ? isIntraday
      ? new Date(label.replace(' ', 'T')).toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : new Date(`${label}T00:00:00`).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
    : '';

  const isBull =
    point.open !== null && point.close !== null ? point.close >= point.open : true;

  return (
    <div className="min-w-[205px] rounded-xl border border-slate-200 bg-white/95 p-3 shadow-elevated backdrop-blur-sm">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
        <p className="font-mono text-[11px] font-medium text-slate-500">
          {formattedDate}
        </p>
        <span
          className={cn(
            'rounded px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase',
            isBull ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700',
          )}
        >
          {isBull ? 'Bull' : 'Bear'}
        </span>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500">O</span>
          <span className="tabular-nums-mono font-medium text-slate-800">
            {formatPrice(point.open)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500">H</span>
          <span className="tabular-nums-mono font-medium text-emerald-700">
            {formatPrice(point.high)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500">L</span>
          <span className="tabular-nums-mono font-medium text-red-600">
            {formatPrice(point.low)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-slate-500">C</span>
          <span className="tabular-nums-mono font-bold text-slate-900">
            {formatPrice(point.close)}
          </span>
        </div>
      </div>

      <div className="mt-2 space-y-1 border-t border-slate-100 pt-1.5 text-xs">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="h-0.5 w-2.5 rounded bg-indigo-600" />
            EMA 20
          </span>
          <span className="tabular-nums-mono font-medium text-indigo-700">
            {formatPrice(point.ema_20)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600">
            <span className="h-0.5 w-2.5 rounded bg-amber-500" />
            EMA 50
          </span>
          <span className="tabular-nums-mono font-medium text-amber-700">
            {formatPrice(point.ema_50)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-500">Volume</span>
          <span className="tabular-nums-mono text-[11px] font-medium text-slate-600">
            {formatVolume(point.volume)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function PriceChartCard({
  ticker,
  ohlcv,
  period,
  onPeriodChange,
  isLoadingPeriod,
  isPositive,
}: PriceChartCardProps) {
  const [chartMode, setChartMode] = useState<ChartMode>('candles');
  const [showEma20, setShowEma20] = useState(true);
  const [showEma50, setShowEma50] = useState(true);
  const [showVolume, setShowVolume] = useState(true);

  const chartData = useMemo<CandleDatum[]>(
    () =>
      ohlcv.map((p) => ({
        ...p,
        candleRange:
          p.low !== null && p.high !== null && Number.isFinite(p.low) && Number.isFinite(p.high)
            ? [p.low, p.high]
            : null,
      })),
    [ohlcv],
  );

  const { priceMin, priceMax, maxVol } = useMemo(() => {
    const vals: number[] = [];
    let volPeak = 0;
    for (const p of chartData) {
      if (chartMode === 'candles') {
        if (typeof p.low === 'number') vals.push(p.low);
        if (typeof p.high === 'number') vals.push(p.high);
      } else if (typeof p.close === 'number') {
        vals.push(p.close);
      }
      if (showEma20 && typeof p.ema_20 === 'number') vals.push(p.ema_20);
      if (showEma50 && typeof p.ema_50 === 'number') vals.push(p.ema_50);
      if (p.volume > volPeak) volPeak = p.volume;
    }
    if (!vals.length) return { priceMin: 0, priceMax: 100, maxVol: 1 };
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const pad = Math.max((max - min) * 0.08, 0.5);
    return {
      priceMin: Math.max(0, Math.floor((min - pad) * 100) / 100),
      priceMax: Math.ceil((max + pad) * 100) / 100,
      maxVol: volPeak || 1,
    };
  }, [chartData, chartMode, showEma20, showEma50]);

  const strokeColor = isPositive ? '#059669' : '#DC2626';
  const gradId = `price-fill-${ticker.replace(/[^a-zA-Z0-9]/g, '')}`;

  const formatTickDate = (raw: string) => {
    if (!raw) return '';
    if (period === '1d' || raw.includes(' ') || raw.includes('T')) {
      const normalized = raw.replace(' ', 'T');
      const d = new Date(normalized);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        });
      }
      return raw.slice(11, 16) || raw;
    }
    const d = new Date(`${raw}T00:00:00`);
    if (period === '1mo' || period === '3mo') {
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
  };

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card sm:p-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            Price Action & Moving Averages
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setShowEma20((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 transition',
                showEma20
                  ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-400',
              )}
            >
              <span className="h-0.5 w-2.5 rounded bg-indigo-600" />
              EMA 20
            </button>
            <button
              type="button"
              onClick={() => setShowEma50((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 transition',
                showEma50
                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                  : 'border-slate-200 bg-white text-slate-400',
              )}
            >
              <span className="h-0.5 w-2.5 rounded bg-amber-500" />
              EMA 50
            </button>
            <button
              type="button"
              onClick={() => setShowVolume((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 transition',
                showVolume
                  ? 'border-slate-200 bg-slate-100 text-slate-700'
                  : 'border-slate-200 bg-white text-slate-400',
              )}
            >
              <span className="h-2 w-2 rounded-sm bg-slate-300" />
              Volume
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Candles / Line Toggle */}
          <div
            className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5"
            role="tablist"
            aria-label="Chart display mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'candles'}
              onClick={() => setChartMode('candles')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-all',
                chartMode === 'candles'
                  ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80'
                  : 'text-slate-500 hover:text-slate-900',
              )}
            >
              <CandlestickChart className="h-3.5 w-3.5" />
              Candles
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartMode === 'line'}
              onClick={() => setChartMode('line')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-all',
                chartMode === 'line'
                  ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80'
                  : 'text-slate-500 hover:text-slate-900',
              )}
            >
              <LineChartIcon className="h-3.5 w-3.5" />
              Line
            </button>
          </div>

          {/* Timeframe Toggle */}
          <div
            className="inline-flex max-w-full flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5"
            role="tablist"
            aria-label="Chart timeframe"
          >
            {PERIODS.map((p) => {
              const active = period === p.value;
              return (
                <button
                  key={p.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={isLoadingPeriod}
                  onClick={() => onPeriodChange(p.value)}
                  className={cn(
                    'tabular-nums-mono rounded-md px-2.5 py-1 text-xs font-semibold transition-all',
                    active
                      ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80'
                      : 'text-slate-500 hover:text-slate-900',
                    isLoadingPeriod && 'opacity-60',
                  )}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Chart Canvas */}
      <div className="relative mt-4 h-[320px] w-full sm:h-[360px]">
        {isLoadingPeriod && (
          <div className="absolute inset-0 z-10 flex items-center justify-center rounded-xl bg-white/60 backdrop-blur-[1px]">
            <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 shadow-sm">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-200 border-t-indigo-600" />
              Updating timeframe...
            </div>
          </div>
        )}

        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity={0.14} />
                <stop offset="95%" stopColor={strokeColor} stopOpacity={0.01} />
              </linearGradient>
            </defs>

            <CartesianGrid
              stroke="#E2E8F0"
              strokeDasharray="3 3"
              vertical={false}
              opacity={0.7}
            />

            <XAxis
              dataKey="date"
              tickFormatter={formatTickDate}
              minTickGap={38}
              tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'JetBrains Mono' }}
              axisLine={{ stroke: '#E2E8F0' }}
              tickLine={false}
            />

            <YAxis
              yAxisId="price"
              orientation="right"
              domain={[priceMin, priceMax]}
              tickFormatter={(v: number) => `$${v.toFixed(v >= 100 ? 0 : 1)}`}
              width={62}
              tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'JetBrains Mono' }}
              axisLine={false}
              tickLine={false}
            />

            <YAxis
              yAxisId="vol"
              orientation="left"
              domain={[0, maxVol * 4.5]}
              hide
            />

            <Tooltip
              content={<CustomTooltip />}
              cursor={{
                stroke: '#94A3B8',
                strokeWidth: 1,
                strokeDasharray: '4 4',
              }}
            />

            {showVolume && (
              <Bar
                yAxisId="vol"
                dataKey="volume"
                fill="#E2E8F0"
                radius={[2, 2, 0, 0]}
                maxBarSize={14}
                isAnimationActive={false}
              />
            )}

            {chartMode === 'candles' ? (
              <Bar
                yAxisId="price"
                dataKey="candleRange"
                shape={<CandlestickShape />}
                isAnimationActive={false}
                maxBarSize={12}
              />
            ) : (
              <Area
                yAxisId="price"
                type="monotone"
                dataKey="close"
                stroke={strokeColor}
                strokeWidth={2}
                fill={`url(#${gradId})`}
                dot={false}
                activeDot={{ r: 4, fill: strokeColor, stroke: '#FFFFFF', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            )}

            {showEma20 && (
              <Line
                yAxisId="price"
                type="monotone"
                dataKey="ema_20"
                stroke="#4F46E5"
                strokeWidth={1.5}
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            )}

            {showEma50 && (
              <Line
                yAxisId="price"
                type="monotone"
                dataKey="ema_50"
                stroke="#F59E0B"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                dot={false}
                connectNulls
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
