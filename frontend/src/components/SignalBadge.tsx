import { cn } from '../lib/format';
import type { SignalLabel } from '../types/stock';

interface SignalBadgeProps {
  signal: SignalLabel | null | undefined;
  size?: 'sm' | 'md';
}

const SIGNAL_STYLES: Record<SignalLabel, { label: string; classes: string; dot: string }> = {
  'STRONG BUY': {
    label: 'Strong Buy',
    classes: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    dot: 'bg-emerald-600',
  },
  BUY: {
    label: 'Buy',
    classes: 'border-emerald-200/80 bg-emerald-50/60 text-emerald-700',
    dot: 'bg-emerald-500',
  },
  HOLD: {
    label: 'Neutral',
    classes: 'border-slate-200 bg-slate-50 text-slate-600',
    dot: 'bg-slate-400',
  },
  SELL: {
    label: 'Sell',
    classes: 'border-red-200/80 bg-red-50/60 text-red-700',
    dot: 'bg-red-500',
  },
  'STRONG SELL': {
    label: 'Strong Sell',
    classes: 'border-red-200 bg-red-50 text-red-700',
    dot: 'bg-red-600',
  },
};

export function SignalBadge({ signal, size = 'sm' }: SignalBadgeProps) {
  if (!signal || !(signal in SIGNAL_STYLES)) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 font-medium text-slate-400',
          size === 'sm' ? 'px-2.5 py-0.5 text-[11px]' : 'px-3 py-1 text-xs',
        )}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
        Pending
      </span>
    );
  }

  const style = SIGNAL_STYLES[signal];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-semibold tracking-tight',
        style.classes,
        size === 'sm' ? 'px-2.5 py-0.5 text-[11px]' : 'px-3 py-1 text-xs',
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', style.dot)} />
      {style.label}
    </span>
  );
}
