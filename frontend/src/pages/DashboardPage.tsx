import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, Navigate } from 'react-router-dom';
import {
  AlertCircle,
  Bell,
  BellRing,
  Bookmark,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ScoreBar } from '../components/ScoreBar';
import { SignalBadge } from '../components/SignalBadge';
import { useAuth } from '../context/AuthContext';
import { useProPrice } from '../hooks/useProPrice';
import { UNIVERSE_FALLBACK_STOCKS } from '../data/universeFallback';
import {
  getSubscriptionStatus,
  toggleSubscriptionAutoRenew,
  type SubscriptionStatusResponse,
} from '../lib/api';
import {
  cn,
  formatPercent,
  formatPrice,
  formatProbability,
  formatRelativeTime,
} from '../lib/format';
import { subscribeToPriceAlerts, supabase } from '../lib/supabase';
import type { PriceAlertRecord, StockRecord, WatchlistWithStock } from '../types/stock';

interface DashboardPageProps {
  stocks: StockRecord[];
}

export function DashboardPage({ stocks }: DashboardPageProps) {
  const { user, profile, isPro, loading: authLoading } = useAuth();
  const { priceLabel } = useProPrice();

  const [watchlist, setWatchlist] = useState<WatchlistWithStock[]>([]);
  const [alerts, setAlerts] = useState<PriceAlertRecord[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // New price alert form
  const [alertTicker, setAlertTicker] = useState('AAPL');
  const [alertCondition, setAlertCondition] = useState<'above' | 'below'>('above');
  const [alertPrice, setAlertPrice] = useState('');
  const [creatingAlert, setCreatingAlert] = useState(false);

  // Paddle subscription & auto-renewal state
  const [subStatus, setSubStatus] = useState<SubscriptionStatusResponse | null>(null);
  const [loadingSub, setLoadingSub] = useState(false);
  const [togglingAutoRenew, setTogglingAutoRenew] = useState(false);

  const tickerCatalog = stocks.length > 0 ? stocks : UNIVERSE_FALLBACK_STOCKS;

  const loadWorkspace = useCallback(async () => {
    if (!user || !supabase) return;
    setLoadingData(true);
    setErrorMsg(null);
    try {
      const [wlRes, alertsRes] = await Promise.all([
        supabase
          .from('watchlists')
          .select('id,user_id,ticker,created_at,stocks(*)')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('price_alerts')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
      ]);

      if (wlRes.error) throw wlRes.error;
      if (alertsRes.error) throw alertsRes.error;

      setWatchlist((wlRes.data ?? []) as unknown as WatchlistWithStock[]);
      setAlerts((alertsRes.data ?? []) as PriceAlertRecord[]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load workspace data.');
    } finally {
      setLoadingData(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    void loadWorkspace();

    if (profile?.paddle_subscription_id) {
      setLoadingSub(true);
      void getSubscriptionStatus()
        .then((res) => setSubStatus(res))
        .catch(() => setSubStatus(null))
        .finally(() => setLoadingSub(false));
    } else {
      setSubStatus(null);
    }

    const unsubscribe = subscribeToPriceAlerts(user.id, (payload) => {
      if (payload.eventType === 'INSERT' && payload.new) {
        setAlerts((prev) => {
          const row = payload.new as PriceAlertRecord;
          if (prev.some((a) => a.id === row.id)) return prev;
          return [row, ...prev];
        });
      } else if (payload.eventType === 'UPDATE' && payload.new) {
        const row = payload.new as PriceAlertRecord;
        setAlerts((prev) => prev.map((a) => (a.id === row.id ? row : a)));
      } else if (payload.eventType === 'DELETE') {
        const oldRow = payload.old as Partial<PriceAlertRecord> | null;
        if (oldRow?.id) {
          setAlerts((prev) => prev.filter((a) => a.id !== oldRow.id));
        }
      }
    });

    return () => unsubscribe();
  }, [user, profile?.paddle_subscription_id, loadWorkspace]);

  const handleToggleAutoRenew = async () => {
    if (!subStatus || togglingAutoRenew) return;
    const targetAutoRenew = !subStatus.auto_renew;
    setTogglingAutoRenew(true);
    setErrorMsg(null);
    try {
      const res = await toggleSubscriptionAutoRenew(targetAutoRenew);
      setSubStatus((prev) =>
        prev
          ? {
              ...prev,
              status: res.status,
              auto_renew: res.auto_renew,
              next_billed_at: res.next_billed_at ?? prev.next_billed_at,
            }
          : prev,
      );
      showToast(res.message);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not update auto-renewal setting.',
      );
    } finally {
      setTogglingAutoRenew(false);
    }
  };

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 3200);
  };

  const handleRemoveWatchlist = async (ticker: string) => {
    if (!user || !supabase) return;
    const { error } = await supabase
      .from('watchlists')
      .delete()
      .eq('user_id', user.id)
      .eq('ticker', ticker);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setWatchlist((prev) => prev.filter((item) => item.ticker !== ticker));
    showToast(`Removed ${ticker} from your watchlist.`);
  };

  const handleCreateAlert = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !supabase) return;
    const parsedPrice = parseFloat(alertPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setErrorMsg('Enter a valid positive target price.');
      return;
    }
    setCreatingAlert(true);
    setErrorMsg(null);
    try {
      const { data, error } = await supabase
        .from('price_alerts')
        .insert({
          user_id: user.id,
          ticker: alertTicker.toUpperCase().trim(),
          condition: alertCondition,
          target_price: parsedPrice,
        })
        .select('*')
        .single();
      if (error) throw error;
      if (data) {
        setAlerts((prev) => {
          const row = data as PriceAlertRecord;
          if (prev.some((a) => a.id === row.id)) return prev;
          return [row, ...prev];
        });
      }
      setAlertPrice('');
      showToast(`Alert created: ${alertTicker} ${alertCondition} ${formatPrice(parsedPrice)}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create price alert.');
    } finally {
      setCreatingAlert(false);
    }
  };

  const handleToggleAlert = async (alert: PriceAlertRecord) => {
    if (!supabase) return;
    const nextTriggered = !alert.is_triggered;
    const { error } = await supabase
      .from('price_alerts')
      .update({
        is_triggered: nextTriggered,
        triggered_at: nextTriggered ? new Date().toISOString() : null,
      })
      .eq('id', alert.id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setAlerts((prev) =>
      prev.map((a) =>
        a.id === alert.id
          ? {
              ...a,
              is_triggered: nextTriggered,
              triggered_at: nextTriggered ? new Date().toISOString() : null,
            }
          : a,
      ),
    );
  };

  const handleDeleteAlert = async (id: string) => {
    if (!supabase) return;
    const { error } = await supabase.from('price_alerts').delete().eq('id', id);
    if (error) {
      setErrorMsg(error.message);
      return;
    }
    setAlerts((prev) => prev.filter((a) => a.id !== id));
    showToast('Price alert deleted.');
  };

  if (authLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login?redirect=/dashboard" replace />;
  }

  const activeAlertsCount = alerts.filter((a) => !a.is_triggered).length;

  return (
    <>
      <Helmet>
        <title>Dashboard · AlphaDesk</title>
        <meta
          name="description"
          content="Manage your AlphaDesk US equity watchlist, real-time price alerts, and subscription status."
        />
      </Helmet>

      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {/* Header & Account Status Card */}
        <section className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
                  Member Workspace
                </h1>
                {isPro ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-0.5 text-xs font-bold text-indigo-700">
                    <Sparkles className="h-3 w-3" />
                    AlphaDesk Pro
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-3 py-0.5 text-xs font-semibold text-slate-600">
                    Free Plan
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-slate-500">
                {profile?.full_name ? `${profile.full_name} · ` : ''}
                {user.email} · Status:{' '}
                <span className="font-medium capitalize text-slate-700">
                  {profile?.subscription_status || 'inactive'}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void loadWorkspace()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', loadingData && 'animate-spin')} />
                Refresh
              </button>
              {!isPro && (
                <Link
                  to="/pricing"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {priceLabel ? `Upgrade to Pro — $${priceLabel}/mo` : 'Upgrade to Pro'}
                </Link>
              )}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Saved Equities
              </p>
              <p className="tabular-nums-mono mt-1 text-2xl font-bold text-slate-900">
                {watchlist.length}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Active Price Alerts
              </p>
              <p className="tabular-nums-mono mt-1 text-2xl font-bold text-indigo-700">
                {activeAlertsCount}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 px-4 py-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Account Role
              </p>
              <p className="mt-1 font-mono text-lg font-bold uppercase text-slate-800">
                {profile?.role || 'user'}
              </p>
            </div>
          </div>

          {/* Subscription & Auto-Renewal Control (only shown for Paddle subscribers) */}
          {profile?.paddle_subscription_id && (
            <div className="mt-4 flex flex-col gap-3 rounded-xl border border-indigo-100 bg-indigo-50/40 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-indigo-200 bg-white text-indigo-600">
                  <CreditCard className="h-4 w-4" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-bold text-slate-900">
                      Monthly Auto-Renewal
                    </p>
                    {loadingSub ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                        <Loader2 className="h-3 w-3 animate-spin" /> Checking Paddle...
                      </span>
                    ) : subStatus ? (
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold uppercase',
                          subStatus.auto_renew
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-amber-200 bg-amber-50 text-amber-700',
                        )}
                      >
                        {subStatus.auto_renew ? 'ON' : 'OFF'}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {subStatus?.auto_renew
                      ? 'Auto-renews monthly via Paddle'
                      : 'Ends at current billing period (no further charges)'}
                    {subStatus?.next_billed_at && (
                      <span className="tabular-nums-mono text-slate-500">
                        {' '}
                        · {subStatus.auto_renew ? 'Next bill' : 'Access until'}{' '}
                        {new Date(subStatus.next_billed_at).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 self-end sm:self-auto">
                <Link
                  to="/pricing"
                  className="text-xs font-medium text-indigo-700 hover:underline"
                >
                  View Plans
                </Link>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(subStatus?.auto_renew)}
                  aria-label="Toggle monthly auto-renewal"
                  disabled={loadingSub || !subStatus || togglingAutoRenew}
                  onClick={() => void handleToggleAutoRenew()}
                  className={cn(
                    'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-50',
                    subStatus?.auto_renew ? 'bg-emerald-600' : 'bg-slate-300',
                  )}
                >
                  <span
                    className={cn(
                      'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                      subStatus?.auto_renew ? 'translate-x-5' : 'translate-x-0',
                    )}
                  />
                </button>
              </div>
            </div>
          )}
        </section>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {feedback && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}

        {/* My Watchlist */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
          <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
            <div className="flex items-center gap-2">
              <Bookmark className="h-4 w-4 text-indigo-600" />
              <h2 className="font-display text-base font-bold text-slate-900">
                My Watchlist
              </h2>
            </div>
            <Link
              to="/"
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Browse Screener →
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 pl-6 pr-3">Asset</th>
                  <th className="px-3 py-3 text-right">Price</th>
                  <th className="px-3 py-3 text-right">1D Change</th>
                  <th className="px-3 py-3">Confluence</th>
                  <th className="px-3 py-3 text-right">ML Prob</th>
                  <th className="px-3 py-3">Signal</th>
                  <th className="py-3 pl-3 pr-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingData ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-8 text-center text-xs text-slate-400">
                      Loading your watchlist...
                    </td>
                  </tr>
                ) : watchlist.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center">
                      <p className="text-sm font-medium text-slate-700">
                        Your watchlist is empty.
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Open any stock terminal and click <strong>Save to Watchlist</strong>.
                      </p>
                    </td>
                  </tr>
                ) : (
                  watchlist.map((row) => {
                    const stock = row.stocks;
                    const isUp = (stock?.change_percent ?? 0) >= 0;
                    return (
                      <tr key={row.id} className="transition hover:bg-slate-50/80">
                        <td className="py-3.5 pl-6 pr-3">
                          <Link
                            to={`/stock/${encodeURIComponent(row.ticker)}`}
                            className="group flex items-center gap-3"
                          >
                            <span className="tabular-nums-mono inline-flex h-8 w-14 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-900 group-hover:border-indigo-200 group-hover:bg-indigo-50 group-hover:text-indigo-700">
                              {row.ticker}
                            </span>
                            <div>
                              <p className="text-[13px] font-semibold text-slate-900 group-hover:text-indigo-700">
                                {stock?.company_name ?? row.ticker}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {stock?.sector ?? 'US Equity'}
                              </p>
                            </div>
                          </Link>
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums-mono text-[13px] font-semibold text-slate-900">
                          {formatPrice(stock?.current_price)}
                        </td>
                        <td className="px-3 py-3.5 text-right">
                          {stock?.change_percent !== null &&
                          stock?.change_percent !== undefined ? (
                            <span
                              className={cn(
                                'tabular-nums-mono rounded-md px-2 py-0.5 text-xs font-semibold',
                                isUp
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-red-50 text-red-700',
                              )}
                            >
                              {formatPercent(stock.change_percent)}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3.5">
                          <ScoreBar score={stock?.confluence_score} />
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums-mono text-[13px] font-semibold text-indigo-700">
                          {formatProbability(stock?.ml_bullish_prob)}
                        </td>
                        <td className="px-3 py-3.5">
                          <SignalBadge signal={stock?.signal_label} />
                        </td>
                        <td className="py-3.5 pl-3 pr-6 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Link
                              to={`/stock/${encodeURIComponent(row.ticker)}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              title="Open terminal"
                            >
                              <ChevronRight className="h-4 w-4" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => void handleRemoveWatchlist(row.ticker)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                              title="Remove from watchlist"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Price Alerts Manager */}
        <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-6 py-4">
            <div className="flex items-center gap-2">
              <BellRing className="h-4 w-4 text-emerald-600" />
              <h2 className="font-display text-base font-bold text-slate-900">
                Price Alerts Manager
              </h2>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                Realtime
              </span>
            </div>
          </div>

          {/* Create Alert Form */}
          <form
            onSubmit={(e) => void handleCreateAlert(e)}
            className="grid gap-3 border-b border-slate-100 bg-slate-50/50 px-6 py-4 sm:grid-cols-12"
          >
            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Ticker
              </label>
              <select
                value={alertTicker}
                onChange={(e) => setAlertTicker(e.target.value)}
                className="tabular-nums-mono mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
              >
                {tickerCatalog.map((s) => (
                  <option key={s.ticker} value={s.ticker}>
                    {s.ticker} — {s.company_name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Condition
              </label>
              <select
                value={alertCondition}
                onChange={(e) => setAlertCondition(e.target.value as 'above' | 'below')}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
              >
                <option value="above">Price crosses above</option>
                <option value="below">Price crosses below</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Target Price ($)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={alertPrice}
                onChange={(e) => setAlertPrice(e.target.value)}
                placeholder="e.g. 225.00"
                className="tabular-nums-mono mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
              />
            </div>

            <div className="flex items-end sm:col-span-3">
              <button
                type="submit"
                disabled={creatingAlert}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
              >
                <Plus className="h-3.5 w-3.5" />
                {creatingAlert ? 'Adding...' : 'Create Alert'}
              </button>
            </div>
          </form>

          {/* Alerts List */}
          <div className="divide-y divide-slate-100">
            {alerts.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <Bell className="mx-auto h-6 w-6 text-slate-300" />
                <p className="mt-2 text-sm font-medium text-slate-700">
                  No price alerts configured yet.
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Add a target threshold above to sync across Supabase Realtime.
                </p>
              </div>
            ) : (
              alerts.map((alert) => (
                <div
                  key={alert.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-3.5 text-sm"
                >
                  <div className="flex items-center gap-3">
                    <Link
                      to={`/stock/${encodeURIComponent(alert.ticker)}`}
                      className="tabular-nums-mono inline-flex h-8 w-14 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-900 hover:border-indigo-200 hover:text-indigo-700"
                    >
                      {alert.ticker}
                    </Link>
                    <div>
                      <p className="text-[13px] font-medium text-slate-900">
                        Alert when{' '}
                        <span className="font-semibold capitalize">
                          {alert.condition.replace('_', ' ')}
                        </span>{' '}
                        <span className="tabular-nums-mono font-bold">
                          {formatPrice(alert.target_price)}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Created {formatRelativeTime(alert.created_at)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleAlert(alert)}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition',
                        alert.is_triggered
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                      )}
                    >
                      {alert.is_triggered ? 'Triggered (Reset)' : 'Armed'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteAlert(alert.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                      title="Delete alert"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </>
  );
}
