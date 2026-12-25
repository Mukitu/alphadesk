import { useCallback, useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronRight,
  RefreshCw,
  ServerOff,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { SignalBadge } from '../components/SignalBadge';
import { ExportReportMenu } from '../components/stock/ExportReportMenu';
import { GroqVerdictCard } from '../components/stock/GroqVerdictCard';
import { IndicatorMatrixCard } from '../components/stock/IndicatorMatrixCard';
import { KeyLevelsCard } from '../components/stock/KeyLevelsCard';
import { MlBreakoutCard } from '../components/stock/MlBreakoutCard';
import { PositionCalculatorCard } from '../components/stock/PositionCalculatorCard';
import { PriceChartCard } from '../components/stock/PriceChartCard';
import { ProGate } from '../components/stock/ProGate';
import { ShareableReportCard } from '../components/stock/ShareableReportCard';
import { getStockAiBrief, getStockDetail, toggleWatchlistRemote } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { useProPrice } from '../hooks/useProPrice';
import {
  cn,
  formatMarketCap,
  formatPercent,
  formatPrice,
  formatRelativeTime,
  formatVolume,
} from '../lib/format';
import type {
  AiBriefResponse,
  ChartPeriod,
  HealthResponse,
  StockDetailResponse,
} from '../types/stock';

interface StockDetailPageProps {
  health: HealthResponse | null;
}

export function StockDetailPage({ health }: StockDetailPageProps) {
  const { ticker: rawTicker } = useParams<{ ticker: string }>();
  const navigate = useNavigate();
  const {
    user,
    isPro,
    isAdmin,
    isSuspended,
    dailyLimit,
    checkAndConsumeDailyQuota,
  } = useAuth();
  const { priceLabel } = useProPrice();
  const ticker = (rawTicker || '').toUpperCase().trim().replace('.', '-');

  const [period, setPeriod] = useState<ChartPeriod>('1y');
  const [data, setData] = useState<StockDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [periodLoading, setPeriodLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [watchlisted, setWatchlisted] = useState(false);
  const [watchlistBusy, setWatchlistBusy] = useState(false);
  const [watchlistToast, setWatchlistToast] = useState<string | null>(null);
  const [quotaAllowed, setQuotaAllowed] = useState(false);
  const [quotaUsed, setQuotaUsed] = useState(0);
  const [quotaLimit, setQuotaLimit] = useState(dailyLimit);
  const [aiBrief, setAiBrief] = useState<AiBriefResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  const reportRef = useRef<HTMLDivElement>(null);

  const appUrl = (import.meta.env.VITE_APP_URL || 'https://alpha.mukisoft.tech').replace(
    /\/+$/,
    '',
  );

  const loadStock = useCallback(
    async (targetPeriod: ChartPeriod, isInitial: boolean, refresh = false) => {
      if (!ticker) return;
      if (isInitial) {
        setLoading(true);
        setError(null);
      } else {
        setPeriodLoading(true);
      }

      try {
        const res = await getStockDetail(ticker, { period: targetPeriod, refresh });
        setData(res);
        setError(null);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to reach AlphaDesk quantitative API.';
        setError(message);
        if (isInitial) setData(null);
      } finally {
        setLoading(false);
        setPeriodLoading(false);
      }
    },
    [ticker],
  );

  const loadAiBrief = useCallback(
    async (refresh = false) => {
      if (!ticker) return;
      setAiLoading(true);
      setAiError(null);
      try {
        const res = await getStockAiBrief(ticker, refresh);
        setAiBrief(res);
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Unable to generate AI verdict.');
      } finally {
        setAiLoading(false);
      }
    },
    [ticker],
  );

  useEffect(() => {
    setPeriod('1y');
    setAiBrief(null);
    void loadStock('1y', true);
  }, [ticker, loadStock]);

  const isProUnlocked = isPro || isAdmin || (Boolean(user) && quotaAllowed);

  // Fetch real-time AlphaDesk Quant AI verdict ONLY when unlocked behind ProGate
  useEffect(() => {
    if (!data || !ticker) return;
    if (!isProUnlocked) {
      setAiBrief(null);
      return;
    }
    if (aiBrief?.ticker === data.ticker) return;
    void loadAiBrief(false);
  }, [data, ticker, isProUnlocked, aiBrief?.ticker, loadAiBrief]);

  // Evaluate daily free analysis quota once stock loads
  useEffect(() => {
    if (!ticker || !data) return;
    if (!user) {
      setQuotaAllowed(false);
      return;
    }
    if (isPro || isAdmin) {
      setQuotaAllowed(true);
      return;
    }
    if (isSuspended) {
      setQuotaAllowed(false);
      return;
    }
    let mounted = true;
    void checkAndConsumeDailyQuota(ticker).then((res) => {
      if (!mounted) return;
      setQuotaAllowed(res.allowed);
      setQuotaUsed(res.used);
      setQuotaLimit(res.limit);
    });
    return () => {
      mounted = false;
    };
  }, [ticker, data, user, isPro, isAdmin, isSuspended, checkAndConsumeDailyQuota]);

  useEffect(() => {
    if (!user || !supabase || !ticker) {
      setWatchlisted(false);
      return;
    }
    let active = true;
    void supabase
      .from('watchlists')
      .select('id')
      .eq('user_id', user.id)
      .eq('ticker', ticker)
      .maybeSingle()
      .then(({ data: row }) => {
        if (active) setWatchlisted(Boolean(row));
      });
    return () => {
      active = false;
    };
  }, [user, ticker]);

  const handleCopyShareLink = useCallback(async () => {
    const shareUrl = window.location.href;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setLinkCopied(true);
    setWatchlistToast('Link copied! Share it anywhere.');
    window.setTimeout(() => {
      setLinkCopied(false);
      setWatchlistToast(null);
    }, 3000);
  }, []);

  const handleShareClick = useCallback(async () => {
    const shareUrl = window.location.href;
    const isTouchOrMobile = window.matchMedia?.('(pointer: coarse)').matches;
    if (isTouchOrMobile && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${ticker} Quant Analysis | AlphaDesk`,
          text: `Live quantitative analysis & ML breakout signal for ${ticker} on AlphaDesk.`,
          url: shareUrl,
        });
        return;
      } catch {
        // User canceled native sheet — fall through quietly
      }
    }
    await handleCopyShareLink();
  }, [ticker, handleCopyShareLink]);

  const handlePeriodChange = (nextPeriod: ChartPeriod) => {
    setPeriod(nextPeriod);
    void loadStock(nextPeriod, false);
  };

  const handleWatchlistClick = async () => {
    if (!user) {
      navigate(`/login?redirect=${encodeURIComponent(`/stock/${ticker}`)}`);
      return;
    }
    if (watchlistBusy) return;

    setWatchlistBusy(true);
    setWatchlistToast(null);
    try {
      // Primary: backend auto-upserts missing tickers into public.stocks before inserting into watchlists
      const res = await toggleWatchlistRemote(ticker);
      setWatchlisted(res.saved);
      setWatchlistToast(res.message);
    } catch {
      // Fallback: direct Supabase toggle (works for already-synced tickers)
      if (!supabase) {
        setWatchlistToast('Unable to reach watchlist service.');
      } else {
        try {
          if (watchlisted) {
            const { error: delErr } = await supabase
              .from('watchlists')
              .delete()
              .eq('user_id', user.id)
              .eq('ticker', ticker);
            if (delErr) throw delErr;
            setWatchlisted(false);
            setWatchlistToast(`Removed ${ticker} from your watchlist.`);
          } else {
            const { error: insErr } = await supabase
              .from('watchlists')
              .insert({ user_id: user.id, ticker });
            if (insErr) throw insErr;
            setWatchlisted(true);
            setWatchlistToast(`${ticker} saved to your AlphaDesk watchlist.`);
          }
        } catch (err) {
          setWatchlistToast(
            err instanceof Error
              ? err.message
              : 'Could not update watchlist. Please try again.',
          );
        }
      }
    } finally {
      setWatchlistBusy(false);
      window.setTimeout(() => setWatchlistToast(null), 3500);
    }
  };

  const companyName = data?.company_name || ticker;
  const seoTitle = `${ticker} (${companyName}) Quant Analysis, Support & Resistance | AlphaDesk`;
  const seoDescription = `Live quantitative technical analysis for ${ticker}: confluence score, support/resistance levels, pivot points, and 5-day ML breakout probability.`;
  const canonicalUrl = `${appUrl}/stock/${encodeURIComponent(ticker)}`;

  return (
    <>
      <Helmet>
        <title>{seoTitle}</title>
        <meta name="description" content={seoDescription} />
        <link rel="canonical" href={canonicalUrl} />
        <meta property="og:title" content={seoTitle} />
        <meta property="og:description" content={seoDescription} />
        <meta property="og:url" content={canonicalUrl} />
        <meta property="og:type" content="article" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={seoTitle} />
        <meta name="twitter:description" content={seoDescription} />
      </Helmet>

      <div className="mx-auto max-w-7xl px-4 pb-10 pt-6 sm:px-6 sm:pt-8 lg:px-8">
        {/* Loading Skeleton */}
        {loading && (
          <div className="animate-pulse space-y-6">
            <div className="h-4 w-56 rounded bg-slate-200/80" />
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex flex-col justify-between gap-4 sm:flex-row">
                <div className="space-y-3">
                  <div className="h-8 w-64 rounded bg-slate-200/80" />
                  <div className="h-4 w-44 rounded bg-slate-100" />
                </div>
                <div className="space-y-2 sm:text-right">
                  <div className="ml-auto h-9 w-36 rounded bg-slate-200/80" />
                  <div className="ml-auto h-5 w-28 rounded bg-slate-100" />
                </div>
              </div>
            </div>
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="h-[420px] rounded-2xl border border-slate-200 bg-white lg:col-span-8" />
              <div className="h-[420px] rounded-2xl border border-slate-200 bg-white lg:col-span-4" />
            </div>
          </div>
        )}

        {/* Offline / Error State */}
        {!loading && error && !data && (
          <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-card sm:p-10">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-600">
              <ServerOff className="h-5 w-5" />
            </span>
            <h1 className="mt-5 font-display text-2xl font-bold text-slate-900">
              Live Analysis Unavailable for {ticker}
            </h1>
            <p className="mt-2 text-sm text-slate-600">{error}</p>
            <p className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left font-mono text-xs text-slate-600">
              Start the AlphaDesk FastAPI backend locally:
              <br />
              <span className="text-indigo-700">
                uvicorn backend.main:app --reload --port 8000
              </span>
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => void loadStock(period, true, true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                <RefreshCw className="h-4 w-4" />
                Retry Lookup
              </button>
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Screener
              </Link>
            </div>
          </div>
        )}

        {/* Full Terminal Content */}
        {!loading && data && (
          <div className="space-y-6">
            {/* Breadcrumb */}
            <nav
              aria-label="Breadcrumb"
              className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500"
            >
              <Link to="/" className="font-medium hover:text-slate-900">
                Markets
              </Link>
              <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
              <span className="font-medium text-slate-600">{data.sector}</span>
              <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
              <span className="tabular-nums-mono font-semibold text-slate-900">
                {data.ticker}
              </span>
            </nav>

            {/* Stock Header Card */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card sm:p-7">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                {/* Identity */}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="tabular-nums-mono inline-flex items-center rounded-lg border border-slate-200 bg-slate-900 px-2.5 py-1 text-sm font-bold text-white">
                      {data.ticker}
                    </span>
                    <SignalBadge signal={data.signal_label} size="md" />
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                      {data.sector}
                    </span>
                  </div>

                  <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                    {data.company_name}
                  </h1>
                  <p className="mt-1 text-xs text-slate-500">
                    {data.industry} · Updated {formatRelativeTime(data.updated_at)}
                    {data.cached ? ' · Cached' : ''}
                  </p>

                  {/* Action Buttons */}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={watchlistBusy}
                      onClick={() => void handleWatchlistClick()}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold shadow-sm transition disabled:opacity-60',
                        watchlisted
                          ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50',
                      )}
                    >
                      {watchlisted ? (
                        <BookmarkCheck className="h-3.5 w-3.5" />
                      ) : (
                        <Bookmark className="h-3.5 w-3.5" />
                      )}
                      {watchlisted ? 'Saved to Watchlist' : 'Save to Watchlist'}
                    </button>

                    <ExportReportMenu
                      ticker={data.ticker}
                      reportRef={reportRef}
                      onCopyLink={handleCopyShareLink}
                    />

                    <button
                      type="button"
                      onClick={() => void handleShareClick()}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold shadow-sm transition',
                        linkCopied
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50',
                      )}
                      title="Share stock report link"
                    >
                      {linkCopied ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Share2 className="h-3.5 w-3.5 text-slate-600" />
                      )}
                      {linkCopied ? 'Link Copied!' : 'Share Link'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void loadStock(period, false, true)}
                      disabled={periodLoading}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
                      title="Refresh live quote"
                    >
                      <RefreshCw
                        className={cn('h-3.5 w-3.5', periodLoading && 'animate-spin')}
                      />
                      Refresh
                    </button>
                  </div>

                  {watchlistToast && (
                    <p className="mt-2.5 text-xs font-medium text-indigo-700">
                      {watchlistToast}
                    </p>
                  )}
                </div>

                {/* Price & Key Telemetry */}
                <div className="flex flex-col gap-4 border-t border-slate-100 pt-4 lg:items-end lg:border-t-0 lg:pt-0">
                  <div className="lg:text-right">
                    <p className="tabular-nums-mono text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
                      {formatPrice(data.current_price)}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2 lg:justify-end">
                      <span
                        className={cn(
                          'tabular-nums-mono inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold',
                          data.change_percent >= 0
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-red-50 text-red-700',
                        )}
                      >
                        {data.change >= 0 ? '+' : ''}
                        {formatPrice(data.change)} ({formatPercent(data.change_percent)})
                      </span>
                      <span className="text-[11px] text-slate-400">1D</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-2.5 text-left lg:text-right">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Volume
                      </p>
                      <p className="tabular-nums-mono mt-0.5 text-xs font-bold text-slate-800">
                        {formatVolume(data.volume)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Mkt Cap
                      </p>
                      <p className="tabular-nums-mono mt-0.5 text-xs font-bold text-slate-800">
                        {formatMarketCap(data.market_cap)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Confluence
                      </p>
                      <p className="tabular-nums-mono mt-0.5 text-xs font-bold text-indigo-700">
                        {data.confluence_score}/100
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* FREE VISIBLE SECTION: Chart + Key Levels */}
            <div className="grid gap-6 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <PriceChartCard
                  ticker={data.ticker}
                  ohlcv={data.ohlcv}
                  period={period}
                  onPeriodChange={handlePeriodChange}
                  isLoadingPeriod={periodLoading}
                  isPositive={data.change_percent >= 0}
                />
              </div>
              <div className="lg:col-span-4">
                <KeyLevelsCard currentPrice={data.current_price} levels={data.levels} />
              </div>
            </div>

            {/* FREE Executive Summary Preview (first 2 lines open) */}
            <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div className="inline-flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-indigo-100 bg-indigo-50 text-indigo-600">
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Executive Quantitative Summary
                  </h2>
                </div>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {isPro || isAdmin
                    ? 'Unlimited Access'
                    : user && quotaAllowed
                      ? `${Math.max(0, quotaLimit - quotaUsed)} of ${quotaLimit} free daily analyses remaining`
                      : 'Preview'}
                </span>
              </div>
              <div className="relative mt-3">
                <p
                  className={cn(
                    'text-sm leading-relaxed text-slate-700',
                    !(isPro || isAdmin || (user && quotaAllowed)) && 'line-clamp-2',
                  )}
                >
                  {data.executive_summary}
                </p>
                {!(isPro || isAdmin || (user && quotaAllowed)) && (
                  <div
                    className="pointer-events-none mt-1 h-4 bg-gradient-to-t from-white to-transparent"
                    aria-hidden="true"
                  />
                )}
              </div>
              {!(isPro || isAdmin || (user && quotaAllowed)) && (
                <p className="text-xs font-medium text-indigo-700">
                  {user
                    ? `Daily free limit reached (${quotaUsed}/${quotaLimit}). Upgrade to AlphaDesk Pro for unlimited institutional analysis.`
                    : `Sign in to get ${quotaLimit} free full stock analyses per day, or upgrade to AlphaDesk Pro for unlimited access.`}
                </p>
              )}
            </section>

            {/* Subtle quota badge above ProGate for logged-in Free users */}
            {user && !isPro && !isAdmin && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-4 py-2.5 text-xs">
                <span className="font-medium text-slate-700">
                  Daily Free Analysis Quota:{' '}
                  <strong className="tabular-nums-mono text-indigo-700">
                    {Math.max(0, quotaLimit - quotaUsed)} of {quotaLimit}
                  </strong>{' '}
                  free daily analyses remaining
                </span>
                <Link
                  to="/pricing"
                  className="font-semibold text-indigo-700 hover:underline"
                >
                  Go Unlimited →
                </Link>
              </div>
            )}

            {/* FREEMIUM BLUR / UNLOCK SECTION */}
            <ProGate
              isPro={isProUnlocked}
              title={
                user && !quotaAllowed
                  ? isSuspended
                    ? 'Account Suspended'
                    : `Daily Free Limit Reached (${quotaUsed}/${quotaLimit})`
                  : priceLabel
                    ? `Unlock Full Quant Intelligence — $${priceLabel}/mo`
                    : 'Unlock Full Quant Intelligence'
              }
              description={
                user && !quotaAllowed
                  ? isSuspended
                    ? 'Your account is currently suspended. Contact contact@mukisoft.tech for assistance.'
                    : `Daily free limit reached (${quotaUsed}/${quotaLimit}). Upgrade to AlphaDesk Pro for unlimited institutional analysis.`
                  : !user
                    ? `Sign in for ${quotaLimit} free full stock analyses every day — or upgrade to AlphaDesk Pro for unlimited ML breakout probabilities, full 20-indicator breakdowns, and risk sizing.`
                    : undefined
              }
              ctaLabel={user ? 'Upgrade to AlphaDesk Pro' : 'Sign In for Free Daily Access'}
              ctaTo={
                user ? '/pricing' : `/login?redirect=${encodeURIComponent(`/stock/${ticker}`)}`
              }
            >
              <GroqVerdictCard
                ticker={data.ticker}
                brief={aiBrief}
                loading={aiLoading}
                error={aiError}
                onRefresh={() => void loadAiBrief(true)}
              />

              <MlBreakoutCard
                ticker={data.ticker}
                mlBullishProb={data.ml_bullish_prob}
                confluenceScore={data.confluence_score}
                breakdown={data.confluence_breakdown}
                modelLoaded={data.model_loaded}
                modelMetrics={health?.model?.metrics}
                modelVersion={health?.model?.version}
              />

              <IndicatorMatrixCard
                currentPrice={data.current_price}
                indicators={data.indicators}
              />

              <PositionCalculatorCard
                ticker={data.ticker}
                currentPrice={data.current_price}
                supportS1={data.levels.support_s1}
                resistanceR1={data.levels.resistance_r1}
              />
            </ProGate>

            {/* Mandatory Page-Level Compliance Disclaimer */}
            <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <p>
                For educational and analytical purposes only. AlphaDesk does not
                provide financial or investment advice.
              </p>
            </div>

            {/* Off-screen high-resolution branded report capture template */}
            <div
              className="pointer-events-none fixed left-[-9999px] top-0 z-[-1]"
              aria-hidden="true"
            >
              <ShareableReportCard ref={reportRef} stock={data} aiBrief={aiBrief} />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
