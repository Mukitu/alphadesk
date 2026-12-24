import { useState, type FormEvent } from 'react';
import { Helmet } from 'react-helmet-async';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { useAuth } from '../context/AuthContext';
import { cn } from '../lib/format';

type AuthTab = 'signin' | 'signup' | 'magic';

export function LoginPage() {
  const { user, loading, signIn, signUp, signInWithMagicLink, resetPassword } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawRedirect = searchParams.get('redirect') || '/dashboard';
  const safeRedirect = rawRedirect.startsWith('/') ? rawRedirect : '/dashboard';

  const [tab, setTab] = useState<AuthTab>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!loading && user) {
    return <Navigate to={safeRedirect} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);

    try {
      if (tab === 'signin') {
        const { error } = await signIn(email.trim(), password);
        if (error) setErrorMsg(error);
        else navigate(safeRedirect, { replace: true });
      } else if (tab === 'signup') {
        const { error, needsConfirmation } = await signUp(
          email.trim(),
          password,
          fullName,
        );
        if (error) {
          setErrorMsg(error);
        } else if (needsConfirmation) {
          setSuccessMsg(
            'Account created! Check your email inbox to verify your address before signing in.',
          );
        } else {
          navigate(safeRedirect, { replace: true });
        }
      } else {
        const { error } = await signInWithMagicLink(email.trim());
        if (error) setErrorMsg(error);
        else setSuccessMsg('Magic sign-in link sent. Check your email inbox.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!email.trim()) {
      setErrorMsg('Enter your email address above first.');
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      const { error } = await resetPassword(email.trim());
      if (error) setErrorMsg(error);
      else setSuccessMsg('Password reset instructions sent to your email.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Helmet>
        <title>Sign In · AlphaDesk</title>
        <meta
          name="description"
          content="Sign in to AlphaDesk to manage your quantitative US stock watchlist, real-time price alerts, and Pro intelligence access."
        />
      </Helmet>

      <section className="mx-auto flex min-h-[calc(100vh-14rem)] max-w-md flex-col justify-center px-4 py-14 sm:px-6">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-7 shadow-elevated sm:p-8">
          <div className="flex flex-col items-center text-center">
            <BrandLogo />
            <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-slate-900">
              {tab === 'signin'
                ? 'Welcome back'
                : tab === 'signup'
                  ? 'Create your account'
                  : 'Magic link & reset'}
            </h1>
            <p className="mt-1.5 text-sm text-slate-500">
              {tab === 'signin'
                ? 'Access your watchlist, alerts, and ML intelligence.'
                : tab === 'signup'
                  ? 'Get 3 free full stock analyses daily with Quant AI.'
                  : 'Receive a passwordless sign-in or recovery link.'}
            </p>
          </div>

          {/* Tab Switcher */}
          <div
            className="mt-6 grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1"
            role="tablist"
          >
            {(
              [
                ['signin', 'Sign In'],
                ['signup', 'Sign Up'],
                ['magic', 'Magic / Reset'],
              ] as Array<[AuthTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => {
                  setTab(key);
                  setErrorMsg(null);
                  setSuccessMsg(null);
                  setShowPassword(false);
                }}
                className={cn(
                  'rounded-lg py-1.5 text-xs font-semibold transition-all',
                  tab === key
                    ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/70'
                    : 'text-slate-500 hover:text-slate-900',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
            {tab === 'signup' && (
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Full Name</span>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Morgan"
                  required
                  autoComplete="name"
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                />
              </label>
            )}

            <label className="block">
              <span className="text-xs font-semibold text-slate-700">Email Address</span>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@firm.com"
                  required
                  autoComplete="email"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                />
              </div>
            </label>

            {tab !== 'magic' && (
              <label className="block">
                <span className="text-xs font-semibold text-slate-700">Password</span>
                <div className="relative mt-1.5">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    minLength={6}
                    autoComplete={tab === 'signin' ? 'current-password' : 'new-password'}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-9 pr-10 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </label>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-700"
              >
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {submitting
                ? 'Please wait...'
                : tab === 'signin'
                  ? 'Sign In'
                  : tab === 'signup'
                    ? 'Create Account'
                    : 'Send Magic Link'}
            </button>

            {tab === 'magic' && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handlePasswordReset()}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
              >
                Send Password Reset Email Instead
              </button>
            )}
          </form>

          <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-slate-100 pt-4 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Secured by Supabase Auth</span>
          </div>
        </div>
      </section>
    </>
  );
}
