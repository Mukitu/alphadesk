import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Search, X } from 'lucide-react';
import { UNIVERSE_FALLBACK_STOCKS } from '../data/universeFallback';
import { cn, formatPercent, formatPrice } from '../lib/format';
import type { StockRecord } from '../types/stock';

interface TickerSearchProps {
  stocks?: StockRecord[];
  variant?: 'navbar' | 'hero';
  placeholder?: string;
  className?: string;
}

export function TickerSearch({
  stocks,
  variant = 'navbar',
  placeholder,
  className,
}: TickerSearchProps) {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const catalog = stocks && stocks.length > 0 ? stocks : UNIVERSE_FALLBACK_STOCKS;

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog.slice(0, variant === 'hero' ? 7 : 6);
    return catalog
      .filter(
        (s) =>
          s.ticker.toLowerCase().includes(q) ||
          s.company_name.toLowerCase().includes(q) ||
          s.sector.toLowerCase().includes(q),
      )
      .sort((a, b) => {
        const aStarts = a.ticker.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = b.ticker.toLowerCase().startsWith(q) ? 0 : 1;
        return aStarts - bStarts || a.ticker.localeCompare(b.ticker);
      })
      .slice(0, 7);
  }, [catalog, query, variant]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const onOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  useEffect(() => {
    if (variant !== 'navbar') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [variant]);

  const selectTicker = (ticker: string) => {
    const clean = ticker.trim().toUpperCase().replace('.', '-');
    if (!clean) return;
    setOpen(false);
    setQuery('');
    navigate(`/stock/${encodeURIComponent(clean)}`);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((prev) => (matches.length ? (prev + 1) % matches.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((prev) =>
        matches.length ? (prev - 1 + matches.length) % matches.length : 0,
      );
    } else if (event.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (matches[activeIndex]) {
        selectTicker(matches[activeIndex].ticker);
      } else if (query.trim()) {
        selectTicker(query.trim());
      }
    }
  };

  const isHero = variant === 'hero';
  const showDirectLookup =
    query.trim().length > 0 &&
    !matches.some((m) => m.ticker.toLowerCase() === query.trim().toLowerCase());

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      <div
        className={cn(
          'flex items-center gap-2.5 border bg-white transition-all duration-150',
          isHero
            ? 'h-14 rounded-2xl border-slate-200 px-4 shadow-elevated focus-within:border-indigo-500 focus-within:shadow-focus'
            : 'h-9 rounded-lg border-slate-200 px-3 shadow-sm focus-within:border-indigo-400 focus-within:shadow-focus',
        )}
      >
        <Search
          className={cn('shrink-0 text-slate-400', isHero ? 'h-5 w-5' : 'h-4 w-4')}
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            placeholder ??
            (isHero
              ? 'Search any US ticker or company (e.g. NVDA, AAPL, MSFT)...'
              : 'Search ticker or company...')
          }
          aria-label="Search US stock ticker"
          autoComplete="off"
          spellCheck={false}
          className={cn(
            'w-full bg-transparent text-slate-900 placeholder:text-slate-400 focus:outline-none',
            isHero ? 'text-[15px]' : 'text-[13px]',
          )}
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Clear search"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : !isHero ? (
          <kbd className="hidden shrink-0 items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 lg:inline-flex">
            ⌘K
          </kbd>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (matches[0]) selectTicker(matches[0].ticker);
              else if (query.trim()) selectTicker(query.trim());
            }}
            className="hidden shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 sm:inline-flex"
          >
            Analyze
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          className={cn(
            'absolute left-0 right-0 z-50 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-elevated',
            isHero ? 'top-[64px]' : 'top-[44px] min-w-[300px]',
          )}
          role="listbox"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <span>{query.trim() ? 'Matching Equities' : 'Top Liquid US Stocks'}</span>
            <span className="font-mono text-[10px]">Enter ↵</span>
          </div>

          <ul className="max-h-72 overflow-y-auto py-1">
            {matches.map((item, idx) => {
              const isActive = idx === activeIndex;
              const isUp = (item.change_percent ?? 0) >= 0;
              return (
                <li key={item.ticker}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => selectTicker(item.ticker)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors',
                      isActive ? 'bg-slate-50' : 'bg-white hover:bg-slate-50',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="tabular-nums-mono inline-flex w-14 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-bold text-slate-900">
                        {item.ticker}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-slate-900">
                          {item.company_name}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">{item.sector}</p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      {item.current_price !== null ? (
                        <>
                          <p className="tabular-nums-mono text-xs font-semibold text-slate-900">
                            {formatPrice(item.current_price)}
                          </p>
                          <p
                            className={cn(
                              'tabular-nums-mono text-[11px] font-medium',
                              isUp ? 'text-emerald-600' : 'text-red-600',
                            )}
                          >
                            {formatPercent(item.change_percent)}
                          </p>
                        </>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-indigo-600">
                          Analyze
                          <ArrowUpRight className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}

            {showDirectLookup && (
              <li className="border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => selectTicker(query.trim())}
                  className="flex w-full items-center justify-between px-3 py-2.5 text-left text-[13px] text-indigo-700 hover:bg-indigo-50/60"
                >
                  <span>
                    Run live quantitative lookup for{' '}
                    <span className="tabular-nums-mono font-bold">
                      {query.trim().toUpperCase()}
                    </span>
                  </span>
                  <ArrowUpRight className="h-4 w-4 shrink-0" />
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
