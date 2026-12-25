import { useEffect, useState, type FormEvent } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import { initializePaddle, type Paddle } from '@paddle/paddle-js';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getPublicSettings } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { PromoCouponRecord } from '../types/stock';

const PADDLE_PRICE_ID =
  import.meta.env.VITE_PADDLE_PRICE_ID || 'pri_01man6jdss2s9wa48nrj1b6ja9';
const PADDLE_CLIENT_TOKEN = (import.meta.env.VITE_PADDLE_CLIENT_TOKEN || '').trim();
const PADDLE_ENV =
  import.meta.env.VITE_PADDLE_ENV === 'sandbox' ? 'sandbox' : 'production';

const FREE_FEATURES = [
  'Live US equity screener (50 liquid stocks)',
  'Interactive Price & Moving Average charts',
  'Classic Support/Resistance & Pivot levels',
  '3 full quantitative stock analyses per day',
  'Saved watchlist & real-time price alerts',
  'Branded PNG / PDF tearsheet exports with QR',
];

const PRO_FEATURES = [
  'Unlimited full quantitative stock analyses',
  'ML 5-Day +3% Breakout Probability gauge',
  'Complete 20-Indicator Institutional Matrix',
  '5-Pillar Confluence Score breakdown bars',
  'Interactive Position Size & Risk Calculator',
  'Full Executive Quantitative Summary',
  'Retina PNG & single-page PDF QR Tearsheets',
  'Priority model upgrades & new equity coverage',
];

const PRO_PRICE_CACHE_KEY = 'alphadesk_pro_price';

function readCachedProPrice(): number | null {
  try {
    const raw = window.localStorage.getItem(PRO_PRICE_CACHE_KEY);
    if (!raw) return null;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedProPrice(price: number): void {
  try {
    window.localStorage.setItem(PRO_PRICE_CACHE_KEY, String(price));
  } catch {
    // ignore storage quota/privacy errors
  }
}

export function PricingPage() {
  const { user, isPro, dailyLimit, refreshProfile } = useAuth();
  const navigate = useNavigate();

  const [paddle, setPaddle] = useState<Paddle | null>(null);
  const [proPrice, setProPrice] = useState<number | null>(() => readCachedProPrice());
  const [activePriceId, setActivePriceId] = useState<string>(PADDLE_PRICE_ID);
  const [showPendingModal, setShowPendingModal] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutNotice, setCheckoutNotice] = useState<string | null>(null);

  // Promo coupon validation
  const [couponInput, setCouponInput] = useState('');
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [appliedCoupon, setAppliedCoupon] = useState<PromoCouponRecord | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);

  const appUrl = (import.meta.env.VITE_APP_URL || 'https://alpha.mukisoft.tech').replace(
    /\/+$/,
    '',
  );

  // Load dynamic pricing & active Paddle Price ID from platform_settings
  useEffect(() => {
    let active = true;

    const applyPrice = (raw: unknown): boolean => {
      const parsed = parseFloat(String(raw ?? ''));
      if (Number.isFinite(parsed) && parsed > 0) {
        if (active) setProPrice(parsed);
        writeCachedProPrice(parsed);
        return true;
      }
      return false;
    };

    const loadFromSupabaseFallback = async (): Promise<boolean> => {
      if (!supabase) return false;
      const { data, error } = await supabase
        .from('platform_settings')
        .select('key,value')
        .in('key', ['pro_monthly_price', 'paddle_price_id']);
      if (error || !data) return false;
      let foundPrice = false;
      for (const row of data) {
        if (row.key === 'pro_monthly_price') {
          if (applyPrice(row.value)) foundPrice = true;
        } else if (row.key === 'paddle_price_id' && String(row.value).trim()) {
          if (active) setActivePriceId(String(row.value).trim());
        }
      }
      return foundPrice;
    };

    void getPublicSettings()
      .then(async (s) => {
        const foundPrice = applyPrice(s.pro_monthly_price);
        if (s.paddle_price_id && s.paddle_price_id.trim() && active) {
          setActivePriceId(s.paddle_price_id.trim());
        }
        if (!foundPrice) {
          const fallbackFound = await loadFromSupabaseFallback();
          if (!fallbackFound && active) {
            setProPrice((prev) => prev ?? 19);
          }
        }
      })
      .catch(async () => {
        const fallbackFound = await loadFromSupabaseFallback();
        if (!fallbackFound && active) {
          setProPrice((prev) => prev ?? 19);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Initialize Paddle Billing SDK when client token is configured
  useEffect(() => {
    if (!PADDLE_CLIENT_TOKEN) return;
    let mounted = true;
    void initializePaddle({
      environment: PADDLE_ENV,
      token: PADDLE_CLIENT_TOKEN,
      eventCallback: (event) => {
        if (event.name === 'checkout.completed') {
          setCheckoutNotice(
            'Checkout completed! Your AlphaDesk Pro access is activating — refreshing profile...',
          );
          window.setTimeout(() => {
            void refreshProfile();
          }, 2000);
        }
      },
    })
      .then((instance) => {
        if (mounted && instance) setPaddle(instance);
      })
      .catch(() => {
        // handled cleanly at click time
      });
    return () => {
      mounted = false;
    };
  }, [refreshProfile]);

  const handleValidateCoupon = async (e: FormEvent) => {
    e.preventDefault();
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setValidatingCoupon(true);
    setCouponError(null);
    setAppliedCoupon(null);

    try {
      if (!supabase) {
        setCouponError('Coupon service unavailable.');
        return;
      }
      const { data, error } = await supabase
        .from('coupons')
        .select('*')
        .eq('code', code)
        .eq('is_active', true)
        .maybeSingle();

      if (error) {
        setCouponError('Could not validate coupon right now.');
        return;
      }
      if (!data) {
        setCouponError(`Promo code "${code}" is invalid or inactive.`);
        return;
      }

      const coupon = data as PromoCouponRecord;
      if (coupon.expires_at && new Date(coupon.expires_at).getTime() < Date.now()) {
        setCouponError(`Promo code "${code}" has expired.`);
        return;
      }
      if (coupon.max_uses !== null && coupon.used_count >= coupon.max_uses) {
        setCouponError(`Promo code "${code}" has reached its maximum redemptions.`);
        return;
      }

      setAppliedCoupon(coupon);
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleUpgradeClick = async () => {
    if (!user) {
      navigate('/login?redirect=/pricing');
      return;
    }

    if (!PADDLE_CLIENT_TOKEN) {
      setShowPendingModal(true);
      return;
    }

    setCheckoutBusy(true);
    setCheckoutNotice(null);
    try {
      let instance = paddle;
      if (!instance) {
        instance =
          (await initializePaddle({
            environment: PADDLE_ENV,
            token: PADDLE_CLIENT_TOKEN,
          })) ?? null;
        if (instance) setPaddle(instance);
      }

      if (!instance) {
        setShowPendingModal(true);
        return;
      }

      const normalizedDiscountCode = appliedCoupon
        ? appliedCoupon.code.trim().toUpperCase()
        : undefined;

      instance.Checkout.open({
        items: [{ priceId: activePriceId || PADDLE_PRICE_ID, quantity: 1 }],
        customer: user.email ? { email: user.email } : undefined,
        ...(normalizedDiscountCode ? { discountCode: normalizedDiscountCode } : {}),
        customData: {
          user_id: user.id,
          email: user.email ?? '',
          ...(normalizedDiscountCode ? { coupon_code: normalizedDiscountCode } : {}),
        },
        settings: {
          displayMode: 'overlay',
          theme: 'light',
          locale: 'en',
          successUrl: `${window.location.origin}/dashboard?upgraded=true`,
        },
      });
    } finally {
      setCheckoutBusy(false);
    }
  };

  const discountedPrice =
    proPrice === null
      ? null
      : appliedCoupon
        ? Math.max(0, proPrice * (1 - appliedCoupon.discount_percent / 100))
        : proPrice;

  const formattedDiscountedPrice =
    discountedPrice === null
      ? null
      : discountedPrice % 1 === 0
        ? discountedPrice.toFixed(0)
        : discountedPrice.toFixed(2);

  return (
    <>
      <Helmet>
        <title>Pricing — AlphaDesk Pro Quant Intelligence</title>
        <meta
          name="description"
          content="Upgrade to AlphaDesk Pro for unlimited institutional US equity analysis, AlphaDesk ML breakout probabilities, full 20-indicator matrix, and position sizing."
        />
        <link rel="canonical" href={`${appUrl}/pricing`} />
      </Helmet>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
        {/* Heading */}
        <div className="mx-auto max-w-2xl text-center">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
            <Sparkles className="h-3.5 w-3.5" />
            Institutional Intelligence Pricing
          </div>
          <h1 className="mt-5 font-display text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Simple, transparent access
          </h1>
          <p className="mt-4 text-base text-slate-600 sm:text-lg">
            Start free with {dailyLimit} full quantitative stock analyses every day, or
            unlock unlimited ML breakout intelligence with AlphaDesk Pro.
          </p>
        </div>

        {checkoutNotice && (
          <div className="mx-auto mt-8 flex max-w-xl items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <span>{checkoutNotice}</span>
          </div>
        )}

        {/* Pricing Grid */}
        <div className="mt-12 grid gap-6 lg:grid-cols-2 lg:items-stretch">
          {/* Free Tier */}
          <div className="flex flex-col rounded-2xl border border-slate-200/90 bg-white p-8 shadow-card">
            <div>
              <h2 className="font-display text-xl font-bold text-slate-900">Free</h2>
              <p className="mt-1 text-sm text-slate-500">
                Essential market screening & daily research quota.
              </p>
              <div className="mt-6 flex items-baseline gap-1.5">
                <span className="tabular-nums-mono text-4xl font-extrabold tracking-tight text-slate-900">
                  $0
                </span>
                <span className="text-sm font-medium text-slate-500">/ month</span>
              </div>
              <p className="mt-1.5 text-xs font-medium text-slate-500">
                {dailyLimit} full quantitative stock analyses per day
              </p>
            </div>

            <ul className="mt-8 flex-1 space-y-3 border-t border-slate-100 pt-6 text-sm text-slate-700">
              {FREE_FEATURES.map((feat) => (
                <li key={feat} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>

            <Link
              to={user ? '/' : '/login'}
              className="mt-8 inline-flex h-11 w-full items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              {user ? 'Explore Screener' : 'Get Started Free'}
            </Link>
          </div>

          {/* Pro Tier */}
          <div className="relative flex flex-col rounded-2xl border-2 border-indigo-600 bg-white p-8 shadow-elevated">
            <span className="absolute -top-3 right-6 rounded-full bg-indigo-600 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white shadow-sm">
              Most Popular
            </span>

            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-xl font-bold text-slate-900">
                  AlphaDesk Pro
                </h2>
                <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-indigo-700 ring-1 ring-indigo-200">
                  Quant AI
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                Unlimited institutional-grade equity intelligence.
              </p>

              <div className="mt-6 flex items-baseline gap-2">
                {proPrice === null || formattedDiscountedPrice === null ? (
                  <span
                    className="inline-block h-10 w-20 animate-pulse rounded-md bg-slate-200"
                    aria-label="Loading price"
                  />
                ) : (
                  <>
                    {appliedCoupon && (
                      <span className="tabular-nums-mono text-2xl font-bold text-slate-300 line-through">
                        ${proPrice % 1 === 0 ? proPrice.toFixed(0) : proPrice.toFixed(2)}
                      </span>
                    )}
                    <span className="tabular-nums-mono text-4xl font-extrabold tracking-tight text-slate-900">
                      ${formattedDiscountedPrice}
                    </span>
                  </>
                )}
                <span className="text-sm font-medium text-slate-500">/ month</span>
              </div>
              <p className="mt-1.5 text-xs font-medium text-indigo-700">
                Unlimited Quant Intelligence · Cancel anytime · 14-day refund window
              </p>
            </div>

            <ul className="mt-8 flex-1 space-y-3 border-t border-slate-100 pt-6 text-sm text-slate-700">
              {PRO_FEATURES.map((feat) => (
                <li key={feat} className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span className="font-medium text-slate-800">{feat}</span>
                </li>
              ))}
            </ul>

            {/* Optional Promo Coupon Input */}
            <form onSubmit={(e) => void handleValidateCoupon(e)} className="mt-6 border-t border-slate-100 pt-5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Promo Coupon (Optional)
              </label>
              <div className="mt-1.5 flex gap-2">
                <div className="relative flex-1">
                  <Tag className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => {
                      setCouponInput(e.target.value.toUpperCase());
                      if (couponError) setCouponError(null);
                    }}
                    placeholder="Enter code (e.g. LAUNCH25)"
                    className="tabular-nums-mono h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-8 pr-3 text-xs font-semibold uppercase text-slate-900 placeholder:normal-case placeholder:font-normal placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={validatingCoupon || !couponInput.trim()}
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  {validatingCoupon ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    'Apply'
                  )}
                </button>
              </div>
              {appliedCoupon && (
                <div className="mt-2 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
                  <span>
                    <strong>{appliedCoupon.code}</strong> applied —{' '}
                    <strong>{appliedCoupon.discount_percent}% OFF</strong>!
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedCoupon(null);
                      setCouponInput('');
                    }}
                    className="text-emerald-700 hover:text-emerald-900"
                    aria-label="Remove coupon"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              {couponError && (
                <p className="mt-1.5 flex items-center gap-1 text-xs text-red-600">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  {couponError}
                </p>
              )}
            </form>

            {isPro ? (
              <Link
                to="/dashboard"
                className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition hover:bg-emerald-700"
              >
                <CheckCircle2 className="h-4 w-4" />
                AlphaDesk Pro Active — Open Workspace
              </Link>
            ) : (
              <button
                type="button"
                disabled={checkoutBusy || proPrice === null}
                onClick={() => void handleUpgradeClick()}
                className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition hover:bg-indigo-700 disabled:opacity-60"
              >
                {checkoutBusy || proPrice === null ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                {proPrice === null || formattedDiscountedPrice === null ? (
                  'Loading price...'
                ) : (
                  <>
                    Upgrade to Pro — ${formattedDiscountedPrice}/mo
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Paddle Merchant of Record & Compliance Links */}
        <div className="mx-auto mt-10 flex max-w-2xl flex-col items-center gap-3 text-center text-xs text-slate-500">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-1.5 shadow-sm">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>
              Secure global billing & tax compliance processed by{' '}
              <strong className="text-slate-800">Paddle</strong> (Merchant of Record)
            </span>
          </div>
          <p>
            By subscribing, you agree to our{' '}
            <Link to="/terms" className="underline hover:text-slate-900">
              Terms of Service
            </Link>
            ,{' '}
            <Link to="/privacy" className="underline hover:text-slate-900">
              Privacy Policy
            </Link>
            , and{' '}
            <Link to="/refund" className="underline hover:text-slate-900">
              14-Day Refund Policy
            </Link>
            . Questions? Contact{' '}
            <a
              href="mailto:contact@mukisoft.tech"
              className="font-medium text-indigo-600 hover:underline"
            >
              contact@mukisoft.tech
            </a>
            .
          </p>
        </div>
      </section>

      {/* Pending Paddle Client Token Modal */}
      {showPendingModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated">
            <div className="flex items-start justify-between gap-3">
              <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50 text-indigo-600">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <button
                type="button"
                onClick={() => setShowPendingModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <h3 className="mt-4 font-display text-lg font-bold text-slate-900">
              Paddle Client Token Pending
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Paddle Client Token pending — add{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-indigo-700">
                VITE_PADDLE_CLIENT_TOKEN
              </code>{' '}
              in{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-800">
                frontend/.env
              </code>{' '}
              to activate live checkout.
            </p>
            <p className="mt-3 text-xs text-slate-500">
              Configured Price ID:{' '}
              <code className="font-mono text-slate-700">
                {activePriceId || PADDLE_PRICE_ID}
              </code>
              {appliedCoupon ? ` · Coupon: ${appliedCoupon.code} (${appliedCoupon.discount_percent}% off)` : ''}
            </p>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPendingModal(false)}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
