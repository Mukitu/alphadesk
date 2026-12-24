import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calculator } from 'lucide-react';
import { cn, formatPrice } from '../../lib/format';

interface PositionCalculatorCardProps {
  ticker: string;
  currentPrice: number;
  supportS1: number;
  resistanceR1: number;
}

export function PositionCalculatorCard({
  ticker,
  currentPrice,
  supportS1,
  resistanceR1,
}: PositionCalculatorCardProps) {
  const defaultStop = useMemo(
    () =>
      supportS1 > 0 && supportS1 < currentPrice
        ? Number(supportS1.toFixed(2))
        : Number((currentPrice * 0.96).toFixed(2)),
    [currentPrice, supportS1],
  );

  const defaultTarget = useMemo(
    () =>
      resistanceR1 > currentPrice
        ? Number(resistanceR1.toFixed(2))
        : Number((currentPrice * 1.06).toFixed(2)),
    [currentPrice, resistanceR1],
  );

  const [accountBalance, setAccountBalance] = useState<string>('1000');
  const [riskPercent, setRiskPercent] = useState<string>('2');
  const [entryPrice, setEntryPrice] = useState<string>(currentPrice.toFixed(2));
  const [stopLoss, setStopLoss] = useState<string>(defaultStop.toFixed(2));
  const [targetPrice, setTargetPrice] = useState<string>(defaultTarget.toFixed(2));

  useEffect(() => {
    setEntryPrice(currentPrice.toFixed(2));
    setStopLoss(defaultStop.toFixed(2));
    setTargetPrice(defaultTarget.toFixed(2));
  }, [ticker, currentPrice, defaultStop, defaultTarget]);

  const calc = useMemo(() => {
    const balance = parseFloat(accountBalance) || 0;
    const riskPct = parseFloat(riskPercent) || 0;
    const entry = parseFloat(entryPrice) || 0;
    const stop = parseFloat(stopLoss) || 0;
    const target = parseFloat(targetPrice) || 0;

    const riskAmount = balance * (riskPct / 100);
    const riskPerShare = entry - stop;
    const rewardPerShare = target - entry;

    const validLong = balance > 0 && riskPct > 0 && entry > 0 && riskPerShare > 0;
    const exactShares = validLong ? riskAmount / riskPerShare : 0;
    const wholeShares = Math.floor(exactShares);
    const positionValue = exactShares * entry;
    const allocationPct = balance > 0 ? (positionValue / balance) * 100 : 0;
    const potentialReward = validLong && rewardPerShare > 0 ? exactShares * rewardPerShare : 0;
    const rewardRiskRatio =
      riskPerShare > 0 && rewardPerShare > 0 ? rewardPerShare / riskPerShare : null;
    const exceedsAccount = positionValue > balance && balance > 0;

    return {
      validLong,
      riskAmount,
      riskPerShare,
      exactShares,
      wholeShares,
      positionValue,
      allocationPct,
      potentialReward,
      rewardRiskRatio,
      exceedsAccount,
    };
  }, [accountBalance, riskPercent, entryPrice, stopLoss, targetPrice]);

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="font-display text-lg font-bold text-slate-900">
            Interactive Position Size & Risk Calculator
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Pre-filled with {ticker} spot entry, S1 stop-loss, and R1 profit target
          </p>
        </div>
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50 text-indigo-600">
          <Calculator className="h-4 w-4" />
        </span>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-12">
        {/* Inputs */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-6">
          <label className="block">
            <span className="text-xs font-semibold text-slate-700">
              Account Balance ($)
            </span>
            <input
              type="number"
              min="0"
              step="100"
              value={accountBalance}
              onChange={(e) => setAccountBalance(e.target.value)}
              className="tabular-nums-mono mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-sm font-medium text-slate-900 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
            />
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-slate-700">
              Risk Per Trade (%)
            </span>
            <input
              type="number"
              min="0.1"
              max="25"
              step="0.25"
              value={riskPercent}
              onChange={(e) => setRiskPercent(e.target.value)}
              className="tabular-nums-mono mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-sm font-medium text-slate-900 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
            />
          </label>

          <label className="block">
            <span className="text-xs font-semibold text-slate-700">
              Entry Price ($)
            </span>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={entryPrice}
              onChange={(e) => setEntryPrice(e.target.value)}
              className="tabular-nums-mono mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-sm font-medium text-slate-900 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
            />
          </label>

          <label className="block">
            <span className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Stop-Loss ($)</span>
              <span className="font-mono text-[10px] font-medium text-emerald-700">
                S1: {formatPrice(supportS1)}
              </span>
            </span>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={stopLoss}
              onChange={(e) => setStopLoss(e.target.value)}
              className="tabular-nums-mono mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-sm font-medium text-slate-900 transition focus:border-red-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-500/15"
            />
          </label>

          <label className="block sm:col-span-2">
            <span className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Profit Target ($)</span>
              <span className="font-mono text-[10px] font-medium text-red-600">
                R1: {formatPrice(resistanceR1)}
              </span>
            </span>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              className="tabular-nums-mono mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-sm font-medium text-slate-900 transition focus:border-emerald-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/15"
            />
          </label>
        </div>

        {/* Outputs */}
        <div className="flex flex-col justify-between gap-4 lg:col-span-6">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700">
                Share Count
              </p>
              <p className="tabular-nums-mono mt-1.5 text-2xl font-bold text-slate-900">
                {calc.validLong ? calc.exactShares.toFixed(2) : '—'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {calc.validLong
                  ? `${calc.wholeShares} whole share${calc.wholeShares === 1 ? '' : 's'}`
                  : 'Set Stop below Entry'}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Position Value
              </p>
              <p className="tabular-nums-mono mt-1.5 text-2xl font-bold text-slate-900">
                {calc.validLong ? formatPrice(calc.positionValue) : '—'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {calc.validLong ? `${calc.allocationPct.toFixed(1)}% of account` : '—'}
              </p>
            </div>

            <div className="rounded-xl border border-red-200/70 bg-red-50/40 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-red-700">
                Max Risk Amount
              </p>
              <p className="tabular-nums-mono mt-1.5 text-xl font-bold text-red-700">
                {calc.validLong ? formatPrice(calc.riskAmount) : '—'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {calc.validLong ? `${formatPrice(calc.riskPerShare)} / share` : '—'}
              </p>
            </div>

            <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                Reward : Risk (R1)
              </p>
              <p
                className={cn(
                  'tabular-nums-mono mt-1.5 text-xl font-bold',
                  calc.rewardRiskRatio && calc.rewardRiskRatio >= 2
                    ? 'text-emerald-700'
                    : 'text-slate-900',
                )}
              >
                {calc.rewardRiskRatio !== null
                  ? `${calc.rewardRiskRatio.toFixed(2)} : 1`
                  : '—'}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {calc.potentialReward > 0
                  ? `Est. +${formatPrice(calc.potentialReward)}`
                  : 'Set Target above Entry'}
              </p>
            </div>
          </div>

          {calc.exceedsAccount && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>
                Position value ({formatPrice(calc.positionValue)}) exceeds account
                balance — widen stop-loss or lower risk % to avoid margin leverage.
              </span>
            </div>
          )}

          {!calc.validLong && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-2.5 text-xs text-red-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>Stop-Loss must be lower than Entry Price for a long setup.</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
