import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { MarketSummaryStrip } from '../components/MarketSummaryStrip';
import { ScreenerTable } from '../components/ScreenerTable';
import { TickerSearch } from '../components/TickerSearch';
import type { HealthResponse, SignalFilter, StockRecord } from '../types/stock';

interface HomePageProps {
  stocks: StockRecord[];
  sectors: string[];
  loading: boolean;
  source: string;
  health: HealthResponse | null;
  realtimeStatus: string;
  recentlyUpdated: Set<string>;
}

const FEATURED_TICKERS = ['NVDA', 'AAPL', 'MSFT', 'TSLA', 'AMZN', 'META'];

const PILLARS = [
  {
    icon: BarChart3,
    title: '20-Indicator Confluence Engine',
    description:
      'Trend alignment, momentum oscillators, Bollinger structure, ADX conviction, and OBV volume flow synthesized into a single 0–100 score.',
  },
  {
    icon: Sparkles,
    title: 'AlphaDesk ML Breakout Probability',
    description:
      'Leak-free TimeSeriesSplit ensemble trained on 5 years of daily OHLCV to estimate 5-trading-day +3% breakout probability.',
  },
  {
    icon: ShieldCheck,
    title: 'Institutional Level Mapping',
    description:
      'Deterministic floor Pivot Points alongside Support S1/S2 and Resistance R1/R2 calculated without forward lookahead.',
  },
];

export function HomePage({
  stocks,
  sectors,
  loading,
  source,
  health: _health,
  realtimeStatus,
  recentlyUpdated,
}: HomePageProps) {
  const [activeSignal, setActiveSignal] = useState<SignalFilter>('ALL');
  const appUrl = import.meta.env.VITE_APP_URL || 'https://alpha.mukisoft.tech';

  return (
    <>
      <Helmet>
        <title>AlphaDesk — Analyze Any US Stock with Quant AI</title>
        <meta
          name="description"
          content="Institutional-grade quantitative stock intelligence for top liquid US equities. Real-time confluence scoring, AlphaDesk ML breakout probabilities, and clean Screener analytics."
        />
        <link rel="canonical" href={appUrl} />
      </Helmet>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-200/70 bg-white">
        <div
          className="hero-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_75%_65%_at_50%_0%,#000_35%,transparent_100%)]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute left-1/2 top-0 h-[340px] w-[720px] -translate-x-1/2 rounded-full bg-indigo-50/70 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative mx-auto max-w-4xl px-4 pb-16 pt-14 text-center sm:px-6 sm:pb-20 sm:pt-20 lg:px-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-200/80 bg-indigo-50/80 px-3.5 py-1 text-xs font-medium text-indigo-700 shadow-sm">
            <Zap className="h-3.5 w-3.5" />
            <span>AlphaDesk Quant Engine · {stocks.length} Liquid US Equities</span>
          </div>

          <h1 className="mt-6 font-display text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-[56px] lg:leading-[1.08]">
            Analyze Any US Stock with{' '}
            <span className="bg-gradient-to-r from-indigo-600 to-slate-900 bg-clip-text text-transparent">
              Quant AI
            </span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
            Institutional-grade equity research without terminal clutter. Combine
            20 technical indicators, deterministic confluence scoring, and AlphaDesk ML
            5-day breakout probabilities in seconds.
          </p>

          {/* Hero Live Search */}
          <div className="mx-auto mt-9 max-w-2xl">
            <TickerSearch stocks={stocks} variant="hero" />

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
              <span>Popular:</span>
              {FEATURED_TICKERS.map((ticker) => (
                <Link
                  key={ticker}
                  to={`/stock/${ticker}`}
                  className="tabular-nums-mono rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700"
                >
                  {ticker}
                </Link>
              ))}
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <a
              href="#screener"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
            >
              Explore Live Screener
              <ArrowRight className="h-4 w-4" />
            </a>
            <Link
              to="/pricing"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
            >
              View Pro Intelligence
            </Link>
          </div>
        </div>
      </section>

      {/* Main Content Stack */}
      <div className="space-y-10 py-10 sm:py-12">
        <MarketSummaryStrip
          stocks={stocks}
          activeSignal={activeSignal}
          onSelectSignal={setActiveSignal}
        />

        <ScreenerTable
          stocks={stocks}
          sectors={sectors}
          loading={loading}
          source={source}
          realtimeStatus={realtimeStatus}
          recentlyUpdated={recentlyUpdated}
          activeSignal={activeSignal}
          onSignalChange={setActiveSignal}
        />

        {/* Institutional Methodology Pillars */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-4 md:grid-cols-3">
            {PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <div
                  key={pillar.title}
                  className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card"
                >
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-indigo-100 bg-indigo-50 text-indigo-600">
                    <Icon className="h-4 w-4" />
                  </span>
                  <h3 className="mt-4 font-display text-[15px] font-bold text-slate-900">
                    {pillar.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {pillar.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </>
  );
}
