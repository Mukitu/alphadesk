import { AlertTriangle, Bot, Loader2, RefreshCw, Sparkles, Target } from 'lucide-react';
import { cn, formatRelativeTime } from '../../lib/format';
import type { AiBriefResponse, AiVerdict } from '../../types/stock';

interface GroqVerdictCardProps {
  ticker: string;
  brief: AiBriefResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

function getVerdictTheme(verdict: AiVerdict | string) {
  if (verdict === 'STRONG BUY' || verdict === 'BUY') {
    return {
      strip: 'from-emerald-600 via-emerald-500 to-teal-500',
      badge: 'border-emerald-200 bg-emerald-600 text-white shadow-emerald-600/20',
      headline: 'text-emerald-900',
      box: 'border-emerald-200/80 bg-emerald-50/50',
    };
  }
  if (verdict === 'HOLD / WAIT' || verdict === 'HOLD') {
    return {
      strip: 'from-amber-500 via-amber-400 to-orange-400',
      badge: 'border-amber-200 bg-amber-500 text-white shadow-amber-500/20',
      headline: 'text-amber-900',
      box: 'border-amber-200/80 bg-amber-50/50',
    };
  }
  return {
    strip: 'from-red-600 via-rose-600 to-red-500',
    badge: 'border-red-200 bg-red-600 text-white shadow-red-600/20',
    headline: 'text-red-900',
    box: 'border-red-200/80 bg-red-50/50',
  };
}

export function GroqVerdictCard({
  ticker,
  brief,
  loading,
  error,
  onRefresh,
}: GroqVerdictCardProps) {
  const theme = getVerdictTheme(brief?.verdict ?? 'HOLD / WAIT');

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
      {/* Accent banner strip */}
      <div className={cn('h-1.5 w-full bg-gradient-to-r', theme.strip)} />

      <div className="p-6">
        {/* Top Row */}
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                <Bot className="h-3.5 w-3.5" />
                {brief?.source === 'groq'
                  ? `Groq AI · ${brief.model}`
                  : 'AlphaDesk AI Strategist'}
              </span>
              {brief?.generated_at && (
                <span className="text-[11px] text-slate-400">
                  Updated {formatRelativeTime(brief.generated_at)}
                  {brief.cached ? ' · Cached' : ''}
                </span>
              )}
            </div>
            <h3 className="mt-2 font-display text-lg font-bold text-slate-900">
              AI Institutional Verdict — {ticker}
            </h3>
          </div>

          <div className="flex items-center gap-2.5">
            {brief && (
              <span
                className={cn(
                  'inline-flex items-center rounded-xl border px-4 py-1.5 font-display text-sm font-extrabold tracking-wide shadow-sm',
                  theme.badge,
                )}
              >
                {brief.verdict}
              </span>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-slate-500" />
              )}
              Refresh AI Brief
            </button>
          </div>
        </div>

        {/* Loading State */}
        {loading && !brief && (
          <div className="flex items-center gap-3 py-8 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
            <span>
              Synthesizing real-time technicals, ML probabilities & key levels via Groq AI...
            </span>
          </div>
        )}

        {/* Error State */}
        {error && !brief && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Verdict Body */}
        {brief && (
          <div className="mt-5 space-y-5">
            {/* Action Headline */}
            <div className={cn('rounded-xl border px-4 py-3', theme.box)}>
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Sparkles className="h-3 w-3 text-indigo-600" />
                Actionable Tactical Headline
              </div>
              <p className={cn('mt-1 font-display text-base font-bold', theme.headline)}>
                {brief.action_headline}
              </p>
            </div>

            {/* Tactical Action Zone */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5">
                <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                  <Target className="h-3 w-3" />
                  Entry Zone
                </p>
                <p className="tabular-nums-mono mt-1.5 text-sm font-bold text-slate-900">
                  {brief.entry_zone}
                </p>
              </div>
              <div className="rounded-xl border border-red-200/80 bg-red-50/40 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-red-700">
                  Stop-Loss (S1)
                </p>
                <p className="tabular-nums-mono mt-1.5 text-sm font-bold text-red-700">
                  {brief.stop_loss}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                  Target 1 (R1)
                </p>
                <p className="tabular-nums-mono mt-1.5 text-sm font-bold text-emerald-700">
                  {brief.target_1}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                  Target 2 (R2)
                </p>
                <p className="tabular-nums-mono mt-1.5 text-sm font-bold text-emerald-800">
                  {brief.target_2}
                </p>
              </div>
            </div>

            {/* Institutional AI Summary */}
            <p className="text-sm leading-relaxed text-slate-700">{brief.ai_summary}</p>

            {/* Risk Note */}
            <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
              <span>{brief.risk_note}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
