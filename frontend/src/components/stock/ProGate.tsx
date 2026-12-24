import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Sparkles,
} from 'lucide-react';
import { cn } from '../../lib/format';

interface ProGateProps {
  isPro?: boolean;
  children: ReactNode;
  title?: string;
  description?: string;
  ctaLabel?: string;
  ctaTo?: string;
}

const HIGHLIGHTS = [
  'ML Breakout Probability & Confluence Breakdown',
  'Full 20-Indicator Institutional Matrix',
  'Entry / Stop-Loss & Position Size Calculator',
];

export function ProGate({
  isPro = false,
  children,
  title = 'Unlock Full Quant Intelligence — $19/mo',
  description = 'Go beyond surface quotes with institutional ML probability models, full technical confluence diagnostics, and disciplined risk sizing.',
  ctaLabel = 'Unlock Full Quant Intelligence',
  ctaTo = '/pricing',
}: ProGateProps) {
  const isDev = import.meta.env.DEV;
  const [searchParams, setSearchParams] = useSearchParams();
  const previewParam = isDev && searchParams.get('previewPro') === 'true';
  const [devUnlocked, setDevUnlocked] = useState(previewParam);

  useEffect(() => {
    if (isDev) {
      setDevUnlocked(searchParams.get('previewPro') === 'true');
    }
  }, [isDev, searchParams]);

  const unlocked = isPro || (isDev && devUnlocked);

  const toggleDevPreview = () => {
    const next = !devUnlocked;
    setDevUnlocked(next);
    const updated = new URLSearchParams(searchParams);
    if (next) updated.set('previewPro', 'true');
    else updated.delete('previewPro');
    setSearchParams(updated, { replace: true });
  };

  return (
    <section aria-label="Pro Quantitative Intelligence" className="relative">
      {/* Dev-only visual inspection toggle (never rendered in production builds) */}
      {isDev && (
        <div className="mb-3 flex justify-end">
          <button
            type="button"
            onClick={toggleDevPreview}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition',
              unlocked
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
            )}
          >
            {unlocked ? (
              <>
                <EyeOff className="h-3 w-3" />
                DEV: Lock Pro Gate
              </>
            ) : (
              <>
                <Eye className="h-3 w-3" />
                DEV: Preview Pro View
              </>
            )}
          </button>
        </div>
      )}

      <div className="relative overflow-hidden rounded-2xl">
        {/* Underlying institutional modules */}
        <div
          className={cn(
            'space-y-6 transition-all duration-300',
            !unlocked && 'pointer-events-none select-none blur-[5px] opacity-85',
          )}
          aria-hidden={!unlocked}
        >
          {children}
        </div>

        {/* High-converting Paywall Overlay */}
        {!unlocked && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-gradient-to-b from-slate-50/35 via-white/60 to-slate-50/80 p-4 backdrop-blur-md">
            <div className="w-full max-w-lg rounded-2xl border border-indigo-200/90 bg-white/95 p-7 text-center shadow-elevated ring-1 ring-indigo-500/10 sm:p-9">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-600/20">
                <Lock className="h-5 w-5" />
              </div>

              <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-0.5 text-[11px] font-semibold text-indigo-700">
                <Sparkles className="h-3 w-3" />
                AlphaDesk Pro
              </div>

              <h3 className="mt-3 font-display text-2xl font-bold tracking-tight text-slate-900">
                {title}
              </h3>
              <p className="mt-2 text-sm text-slate-600">{description}</p>

              <ul className="mx-auto mt-6 max-w-sm space-y-2.5 text-left text-sm text-slate-700">
                {HIGHLIGHTS.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-7 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
                <Link
                  to={ctaTo}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700"
                >
                  {ctaLabel}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
              <p className="mt-3 text-[11px] text-slate-400">
                Cancel anytime · Pro checkout launching soon
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
