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
import { useProPrice } from '../../hooks/useProPrice';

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
  title,
  description = 'Go beyond surface quotes with institutional ML probability models, full technical confluence diagnostics, and disciplined risk sizing.',
  ctaLabel = 'Unlock Full Quant Intelligence',
  ctaTo = '/pricing',
}: ProGateProps) {
  const isDev = import.meta.env.DEV;
  const { priceLabel } = useProPrice();
  const resolvedTitle =
    title ??
    (priceLabel
      ? `Unlock Full Quant Intelligence — $${priceLabel}/mo`
      : 'Unlock Full Quant Intelligence');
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

      <div
        className={cn(
          'relative overflow-hidden rounded-2xl',
          !unlocked && 'max-h-[440px] sm:max-h-[480px]',
        )}
      >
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
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-gradient-to-t from-white via-white/90 to-slate-50/40 p-3 backdrop-blur-md sm:p-5">
            <div className="w-full max-w-lg rounded-2xl border border-indigo-200/90 bg-white/95 p-5 text-center shadow-elevated ring-1 ring-indigo-500/10 sm:p-8">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-md shadow-indigo-600/20 sm:h-12 sm:w-12 sm:rounded-2xl">
                <Lock className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>

              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-0.5 text-[11px] font-semibold text-indigo-700">
                <Sparkles className="h-3 w-3" />
                AlphaDesk Pro
              </div>

              <h3 className="mt-2.5 font-display text-lg font-bold tracking-tight text-slate-900 sm:mt-3 sm:text-2xl">
                {resolvedTitle}
              </h3>
              <p className="mt-1.5 text-xs text-slate-600 sm:mt-2 sm:text-sm">{description}</p>

              <ul className="mx-auto mt-4 max-w-sm space-y-1.5 text-left text-xs text-slate-700 sm:mt-5 sm:space-y-2 sm:text-sm">
                {HIGHLIGHTS.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 sm:h-4 sm:w-4" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-5 flex flex-col gap-2 sm:mt-6 sm:flex-row sm:justify-center">
                <Link
                  to={ctaTo}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700 sm:px-6 sm:py-3 sm:text-sm"
                >
                  {ctaLabel}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
              <p className="mt-2.5 text-[10px] text-slate-400 sm:text-[11px]">
                Cancel anytime · Secure billing via Paddle
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
