import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { consumeQuotaRemote, getPublicSettings } from '../lib/api';
import { supabase } from '../lib/supabase';
import type { ProfileRecord, UserRole } from '../types/stock';

export const OWNER_SUPER_ADMIN_EMAIL = 'mukituislamnishat@gmail.com';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: ProfileRecord | null;
  isPro: boolean;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  isSuspended: boolean;
  role: UserRole;
  dailyLimit: number;
  dailyUsedCount: number;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
  ) => Promise<{ error: string | null; needsConfirmation?: boolean }>;
  signInWithMagicLink: (email: string) => Promise<{ error: string | null }>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  checkAndConsumeDailyQuota: (ticker: string) => Promise<{
    allowed: boolean;
    used: number;
    limit: number;
    unlimited: boolean;
  }>;
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function readLocalTickers(userId: string): string[] {
  try {
    const raw = window.localStorage.getItem(`alphadesk_quota_${userId}_${todayKey()}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function writeLocalTickers(userId: string, tickers: string[]): void {
  try {
    window.localStorage.setItem(
      `alphadesk_quota_${userId}_${todayKey()}`,
      JSON.stringify(Array.from(new Set(tickers))),
    );
  } catch {
    // ignore storage errors
  }
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [dailyLimit, setDailyLimit] = useState<number>(3);
  const [dailyUsedCount, setDailyUsedCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);

  const loadSettings = useCallback(async () => {
    try {
      const settings = await getPublicSettings();
      const parsed = parseInt(settings.free_daily_analysis_limit ?? '3', 10);
      if (Number.isFinite(parsed) && parsed >= 0) {
        setDailyLimit(parsed);
        return;
      }
    } catch {
      // Fallback to direct Supabase read
      if (supabase) {
        try {
          const { data } = await supabase
            .from('platform_settings')
            .select('value')
            .eq('key', 'free_daily_analysis_limit')
            .maybeSingle();
          if (data?.value !== undefined) {
            const parsed = parseInt(String(data.value), 10);
            if (Number.isFinite(parsed) && parsed >= 0) setDailyLimit(parsed);
          }
        } catch {
          // retain default 3
        }
      }
    }
  }, []);

  const loadProfile = useCallback(async (userId: string) => {
    if (!supabase) return;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (!error && data) {
        const rec = data as ProfileRecord;
        setProfile(rec);
        const today = todayKey();
        const remoteCount =
          rec.daily_analyses_date === today ? Number(rec.daily_analyses_count ?? 0) : 0;
        const localCount = readLocalTickers(userId).length;
        setDailyUsedCount(Math.max(remoteCount, localCount));
      } else {
        setProfile(null);
        setDailyUsedCount(readLocalTickers(userId).length);
      }
    } catch {
      setProfile(null);
      setDailyUsedCount(readLocalTickers(userId).length);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    void supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      const currentSession = data.session;
      setSession(currentSession);
      setUser(currentSession?.user ?? null);
      if (currentSession?.user) {
        await loadProfile(currentSession.user.id);
      }
      if (mounted) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        void loadProfile(nextSession.user.id);
      } else {
        setProfile(null);
        setDailyUsedCount(0);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const isOwnerEmail = Boolean(
    (user?.email || profile?.email || '').trim().toLowerCase() === OWNER_SUPER_ADMIN_EMAIL,
  );

  const effectiveRole: UserRole = isOwnerEmail
    ? 'super_admin'
    : ((profile?.role as UserRole) ?? 'user');

  const isSuperAdmin = isOwnerEmail || effectiveRole === 'super_admin';
  const isAdmin = isSuperAdmin || effectiveRole === 'admin';
  const isSuspended = !isOwnerEmail && Boolean(profile?.is_suspended);

  const proExpired = Boolean(
    profile?.pro_expires_at && new Date(profile.pro_expires_at).getTime() < Date.now(),
  );
  const isPro = isOwnerEmail || isAdmin || (Boolean(profile?.is_pro) && !proExpired && !isSuspended);

  const signIn = async (email: string, password: string) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error?.message ?? null };
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName.trim() },
        emailRedirectTo: `${window.location.origin}/dashboard`,
      },
    });
    if (error) return { error: error.message };
    return { error: null, needsConfirmation: !data.session };
  };

  const signInWithMagicLink = async (email: string) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/dashboard` },
    });
    return { error: error?.message ?? null };
  };

  const resetPassword = async (email: string) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    });
    return { error: error?.message ?? null };
  };

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setUser(null);
    setProfile(null);
    setDailyUsedCount(0);
  };

  const refreshProfile = useCallback(async () => {
    if (user?.id) {
      await loadProfile(user.id);
    }
    await loadSettings();
  }, [user?.id, loadProfile, loadSettings]);

  const checkAndConsumeDailyQuota = useCallback(
    async (ticker: string) => {
      const cleanTicker = ticker.trim().toUpperCase();
      if (!user) {
        return { allowed: false, used: 0, limit: dailyLimit, unlimited: false };
      }
      if (isPro || isAdmin) {
        return { allowed: true, used: 0, limit: dailyLimit, unlimited: true };
      }
      if (isSuspended) {
        return { allowed: false, used: dailyLimit, limit: dailyLimit, unlimited: false };
      }

      const viewedToday = readLocalTickers(user.id);
      if (viewedToday.includes(cleanTicker)) {
        const currentUsed = Math.max(dailyUsedCount, viewedToday.length);
        return { allowed: true, used: currentUsed, limit: dailyLimit, unlimited: false };
      }

      const currentUsed = Math.max(dailyUsedCount, viewedToday.length);
      if (currentUsed >= dailyLimit) {
        return { allowed: false, used: currentUsed, limit: dailyLimit, unlimited: false };
      }

      // Optimistically record locally so UX is instant & survives offline/unmigrated DB
      const nextTickers = [...viewedToday, cleanTicker];
      writeLocalTickers(user.id, nextTickers);
      const nextUsed = nextTickers.length;
      setDailyUsedCount(nextUsed);

      // Sync to Supabase via backend service_role helper (non-blocking)
      try {
        const remote = await consumeQuotaRemote(user.id);
        if (remote.persisted && typeof remote.count === 'number') {
          setDailyUsedCount(Math.max(nextUsed, remote.count));
          return {
            allowed: remote.allowed,
            used: Math.max(nextUsed, remote.count),
            limit: remote.limit ?? dailyLimit,
            unlimited: Boolean(remote.unlimited),
          };
        }
      } catch {
        // localStorage fallback remains authoritative when backend service_role isn't configured
      }

      return { allowed: true, used: nextUsed, limit: dailyLimit, unlimited: false };
    },
    [user, isPro, isAdmin, isSuspended, dailyLimit, dailyUsedCount],
  );

  const value: AuthContextValue = {
    session,
    user,
    profile,
    isPro,
    isAdmin,
    isSuperAdmin,
    isSuspended,
    role: effectiveRole,
    dailyLimit,
    dailyUsedCount,
    loading,
    signIn,
    signUp,
    signInWithMagicLink,
    resetPassword,
    signOut,
    refreshProfile,
    checkAndConsumeDailyQuota,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return ctx;
}
