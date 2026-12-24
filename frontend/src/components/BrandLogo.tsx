import { Link } from 'react-router-dom';
import { cn } from '../lib/format';

interface BrandLogoProps {
  compact?: boolean;
  className?: string;
}

export function BrandLogo({ compact = false, className }: BrandLogoProps) {
  return (
    <Link
      to="/"
      className={cn(
        'group inline-flex items-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 rounded-lg',
        className,
      )}
      aria-label="AlphaDesk Home"
    >
      <span className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white shadow-sm ring-1 ring-slate-900/10 transition-transform duration-150 group-hover:scale-[1.03]">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="text-white"
        >
          <path
            d="M4 17.5L9.5 11.5L13.5 14.5L20 6.5"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M15.5 6.5H20V11"
            stroke="#818CF8"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      {!compact && (
        <span className="flex items-baseline gap-1.5">
          <span className="font-display text-[17px] font-bold tracking-tight text-slate-900">
            Alpha<span className="text-indigo-600">Desk</span>
          </span>
          <span className="hidden rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500 sm:inline-flex">
            Quant
          </span>
        </span>
      )}
    </Link>
  );
}
