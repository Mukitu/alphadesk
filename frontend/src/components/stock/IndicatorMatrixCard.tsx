import { cn, formatPrice, formatVolume } from '../../lib/format';
import type { TechnicalIndicators } from '../../types/stock';

interface IndicatorMatrixCardProps {
  currentPrice: number;
  indicators: TechnicalIndicators;
}

type Status = 'Bullish' | 'Neutral' | 'Bearish';

interface IndicatorItem {
  name: string;
  value: string;
  note: string;
  status: Status;
}

const STATUS_STYLES: Record<Status, string> = {
  Bullish: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Neutral: 'border-slate-200 bg-slate-50 text-slate-600',
  Bearish: 'border-red-200 bg-red-50 text-red-700',
};

function fmt(val: number | undefined, decimals = 2): string {
  if (val === undefined || !Number.isFinite(val)) return '—';
  return val.toFixed(decimals);
}

export function IndicatorMatrixCard({
  currentPrice,
  indicators: ind,
}: IndicatorMatrixCardProps) {
  const rsi = ind.rsi_14 ?? 50;
  const macd = ind.macd ?? 0;
  const macdSig = ind.macd_signal ?? 0;
  const macdHist = ind.macd_hist ?? 0;
  const ema20 = ind.ema_20 ?? currentPrice;
  const ema50 = ind.ema_50 ?? currentPrice;
  const ema200 = ind.ema_200 ?? currentPrice;
  const sma50 = ind.sma_50 ?? currentPrice;
  const sma200 = ind.sma_200 ?? currentPrice;
  const adx = ind.adx_14 ?? 0;
  const plusDi = ind.plus_di_14 ?? 0;
  const minusDi = ind.minus_di_14 ?? 0;
  const stochK = ind.stoch_k ?? 50;
  const stochD = ind.stoch_d ?? 50;
  const bbUpper = ind.bb_upper ?? currentPrice;
  const bbMid = ind.bb_mid ?? currentPrice;
  const bbLower = ind.bb_lower ?? currentPrice;
  const atr = ind.atr_14 ?? 0;
  const pivot = ind.pivot_point ?? currentPrice;
  const s1 = ind.support_s1 ?? currentPrice;
  const s2 = ind.support_s2 ?? currentPrice;
  const r1 = ind.resistance_r1 ?? currentPrice;
  const r2 = ind.resistance_r2 ?? currentPrice;
  const obv = ind.obv ?? 0;
  const volRatio = ind.volume_ratio ?? 1;

  const groups: Array<{ title: string; subtitle: string; items: IndicatorItem[] }> = [
    {
      title: 'Trend & Moving Averages',
      subtitle: 'Structural alignment across horizons',
      items: [
        {
          name: 'EMA (20)',
          value: formatPrice(ema20),
          note: currentPrice >= ema20 ? 'Price above' : 'Price below',
          status: currentPrice >= ema20 ? 'Bullish' : 'Bearish',
        },
        {
          name: 'EMA (50)',
          value: formatPrice(ema50),
          note: currentPrice >= ema50 ? 'Price above' : 'Price below',
          status: currentPrice >= ema50 ? 'Bullish' : 'Bearish',
        },
        {
          name: 'EMA (200)',
          value: formatPrice(ema200),
          note: currentPrice >= ema200 ? 'Long-term up' : 'Long-term down',
          status: currentPrice >= ema200 ? 'Bullish' : 'Bearish',
        },
        {
          name: 'SMA (50)',
          value: formatPrice(sma50),
          note: sma50 >= sma200 ? 'Golden cross' : 'Death cross',
          status: sma50 >= sma200 ? 'Bullish' : 'Bearish',
        },
        {
          name: 'SMA (200)',
          value: formatPrice(sma200),
          note: currentPrice >= sma200 ? 'Secular bull' : 'Below baseline',
          status: currentPrice >= sma200 ? 'Bullish' : 'Bearish',
        },
        {
          name: 'ADX (14)',
          value: fmt(adx, 1),
          note: adx >= 25 ? (plusDi >= minusDi ? 'Strong up' : 'Strong down') : 'Range-bound',
          status: adx >= 25 ? (plusDi >= minusDi ? 'Bullish' : 'Bearish') : 'Neutral',
        },
      ],
    },
    {
      title: 'Momentum & Oscillators',
      subtitle: 'Velocity, crosses, and exhaustion',
      items: [
        {
          name: 'RSI (14)',
          value: fmt(rsi, 1),
          note: rsi >= 70 ? 'Overbought' : rsi <= 30 ? 'Oversold' : rsi >= 50 ? 'Constructive' : 'Softening',
          status: rsi >= 70 ? 'Bearish' : rsi >= 50 || rsi <= 30 ? 'Bullish' : 'Neutral',
        },
        {
          name: 'MACD (12,26)',
          value: fmt(macd, 2),
          note: macd >= macdSig ? 'Above signal' : 'Below signal',
          status: macd >= macdSig ? 'Bullish' : 'Bearish',
        },
        {
          name: 'MACD Signal (9)',
          value: fmt(macdSig, 2),
          note: macdSig >= 0 ? 'Positive regime' : 'Negative regime',
          status: macdSig > 0 ? 'Bullish' : macdSig < 0 ? 'Bearish' : 'Neutral',
        },
        {
          name: 'MACD Histogram',
          value: `${macdHist >= 0 ? '+' : ''}${fmt(macdHist, 2)}`,
          note: macdHist >= 0 ? 'Expanding bull' : 'Bearish spread',
          status: macdHist > 0 ? 'Bullish' : macdHist < 0 ? 'Bearish' : 'Neutral',
        },
        {
          name: 'Stochastic %K',
          value: fmt(stochK, 1),
          note: stochK > stochD ? 'Above %D' : 'Below %D',
          status: stochK > stochD && stochK < 85 ? 'Bullish' : stochK < 20 ? 'Bullish' : stochK > 85 ? 'Bearish' : 'Neutral',
        },
        {
          name: 'Stochastic %D',
          value: fmt(stochD, 1),
          note: stochD <= 20 ? 'Oversold zone' : stochD >= 80 ? 'Overbought zone' : 'Mid-range',
          status: stochD <= 20 ? 'Bullish' : stochD >= 80 ? 'Bearish' : 'Neutral',
        },
      ],
    },
    {
      title: 'Volatility & Price Structure',
      subtitle: 'Bands, true range, and floor pivots',
      items: [
        {
          name: 'Bollinger Upper',
          value: formatPrice(bbUpper),
          note: currentPrice >= bbUpper ? 'Extended above' : 'Upper envelope',
          status: currentPrice >= bbUpper ? 'Bearish' : 'Neutral',
        },
        {
          name: 'Bollinger Mid',
          value: formatPrice(bbMid),
          note: currentPrice >= bbMid ? 'Upper half' : 'Lower half',
          status: currentPrice >= bbMid ? 'Bullish' : 'Bearish',
        },
        {
          name: 'Bollinger Lower',
          value: formatPrice(bbLower),
          note: currentPrice <= bbLower ? 'Oversold test' : 'Lower cushion',
          status: currentPrice <= bbLower ? 'Bullish' : 'Neutral',
        },
        {
          name: 'ATR (14)',
          value: formatPrice(atr),
          note: `${currentPrice > 0 ? ((atr / currentPrice) * 100).toFixed(2) : '0.00'}% daily vol`,
          status: 'Neutral',
        },
        {
          name: 'Pivot Point',
          value: formatPrice(pivot),
          note: currentPrice >= pivot ? 'Trading above' : 'Trading below',
          status: currentPrice >= pivot ? 'Bullish' : 'Bearish',
        },
      ],
    },
    {
      title: 'Volume & Key Boundaries',
      subtitle: 'Liquidity conviction and outer levels',
      items: [
        {
          name: 'OBV',
          value: `${obv >= 0 ? '' : '-'}${formatVolume(Math.abs(obv))}`,
          note: obv > 0 ? 'Net accumulation' : 'Net distribution',
          status: obv > 0 ? 'Bullish' : obv < 0 ? 'Bearish' : 'Neutral',
        },
        {
          name: 'Volume Ratio',
          value: `${fmt(volRatio, 2)}x`,
          note: volRatio >= 1.3 ? 'High conviction' : volRatio <= 0.7 ? 'Light volume' : 'Average flow',
          status: volRatio >= 1.3 ? 'Bullish' : volRatio <= 0.7 ? 'Neutral' : 'Neutral',
        },
        {
          name: 'Support S1 / S2',
          value: `${formatPrice(s1)} / ${formatPrice(s2)}`,
          note: currentPrice >= s1 ? 'Above S1 floor' : 'Testing S1/S2',
          status: currentPrice >= s1 ? 'Bullish' : 'Bearish',
        },
        {
          name: 'Resistance R1 / R2',
          value: `${formatPrice(r1)} / ${formatPrice(r2)}`,
          note: currentPrice >= r1 ? 'Breakout zone' : 'Overhead supply',
          status: currentPrice >= r1 ? 'Bullish' : 'Neutral',
        },
      ],
    },
  ];

  const allItems = groups.flatMap((g) => g.items);
  const bullCount = allItems.filter((i) => i.status === 'Bullish').length;
  const neutCount = allItems.filter((i) => i.status === 'Neutral').length;
  const bearCount = allItems.filter((i) => i.status === 'Bearish').length;

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card">
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-900">
            Complete 20-Indicator Matrix
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Grouped institutional telemetry with deterministic bias classification
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
          <span className="tabular-nums-mono rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
            {bullCount} Bullish
          </span>
          <span className="tabular-nums-mono rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-slate-600">
            {neutCount} Neutral
          </span>
          <span className="tabular-nums-mono rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-red-700">
            {bearCount} Bearish
          </span>
        </div>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        {groups.map((group) => (
          <div
            key={group.title}
            className="overflow-hidden rounded-xl border border-slate-200/80 bg-slate-50/40"
          >
            <div className="border-b border-slate-200/70 bg-white px-4 py-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                {group.title}
              </h4>
              <p className="text-[11px] text-slate-500">{group.subtitle}</p>
            </div>
            <ul className="divide-y divide-slate-100 bg-white">
              {group.items.map((item) => (
                <li
                  key={item.name}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">{item.name}</p>
                    <p className="text-[11px] text-slate-400">{item.note}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="tabular-nums-mono font-semibold text-slate-900">
                      {item.value}
                    </span>
                    <span
                      className={cn(
                        'inline-flex w-[62px] justify-center rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                        STATUS_STYLES[item.status],
                      )}
                    >
                      {item.status}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
