import { cn } from '../lib/format';

interface ScoreBarProps {
  score: number | null | undefined;
  showLabel?: boolean;
  className?: string;
}

export function ScoreBar({ score, showLabel = true, className }: ScoreBarProps) {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return (
      <div className={cn('flex items-center gap-2', className)}>
        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100" />
        {showLabel && (
          <span className="tabular-nums-mono text-xs text-slate-400">—</span>
        )}
      </div>
    );
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const barColor =
    clamped >= 70
      ? 'bg-emerald-600'
      : clamped >= 55
        ? 'bg-emerald-500'
        : clamped >= 40
          ? 'bg-slate-400'
          : 'bg-red-500';
  const textColor =
    clamped >= 70
      ? 'text-emerald-700'
      : clamped >= 55
        ? 'text-emerald-600'
        : clamped >= 40
          ? 'text-slate-700'
          : 'text-red-600';

  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <div
        className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 ring-1 ring-inset ring-slate-200/60"
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={cn('h-full rounded-full transition-all duration-300', barColor)}
          style={{ width: `${clamped}%` }}
        />
      </div>
      {showLabel && (
        <span className={cn('tabular-nums-mono w-7 text-right text-xs font-semibold', textColor)}>
          {clamped}
        </span>
      )}
    </div>
  );
}
