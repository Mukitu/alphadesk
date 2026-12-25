import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Ban,
  Calendar,
  CheckCircle2,
  Cpu,
  Lock,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  adminCreateCoupon,
  adminDeleteCoupon,
  adminDeleteSetting,
  adminDeleteUser,
  adminListCoupons,
  adminListSettings,
  adminListUsers,
  adminSuspendUser,
  adminUpdateCoupon,
  adminUpdateUserPro,
  adminUpdateUserRole,
  adminUpsertSetting,
  fetchAdminBootstrap,
  triggerMlRetrain,
} from '../lib/api';
import { cn, formatRelativeTime } from '../lib/format';
import { supabase } from '../lib/supabase';
import type {
  HealthResponse,
  ModelRunRecord,
  PlatformSettingRecord,
  ProfileRecord,
  PromoCouponRecord,
  UserRole,
} from '../types/stock';

interface AdminPageProps {
  health: HealthResponse | null;
}

type AdminTab = 'users' | 'coupons' | 'settings' | 'ml';

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return 'Lifetime / None';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function AdminPage({ health }: AdminPageProps) {
  const { user, isAdmin, isSuperAdmin, loading: authLoading } = useAuth();

  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Data
  const [users, setUsers] = useState<ProfileRecord[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [coupons, setCoupons] = useState<PromoCouponRecord[]>([]);
  const [settings, setSettings] = useState<PlatformSettingRecord[]>([]);
  const [modelRuns, setModelRuns] = useState<ModelRunRecord[]>([]);
  const [activeAlertsCount, setActiveAlertsCount] = useState<number>(0);

  // Grant Pro / Edit Expiry modal state
  const [grantTarget, setGrantTarget] = useState<ProfileRecord | null>(null);
  const [grantMode, setGrantMode] = useState<'7' | '30' | '90' | '365' | 'lifetime' | 'custom'>('30');
  const [grantStatus, setGrantStatus] = useState<'active' | 'trialing'>('active');
  const [customExpiry, setCustomExpiry] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Coupon form state
  const [editingCouponId, setEditingCouponId] = useState<string | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponDiscount, setCouponDiscount] = useState('25');
  const [couponMaxUses, setCouponMaxUses] = useState('');
  const [couponExpiry, setCouponExpiry] = useState('');
  const [savingCoupon, setSavingCoupon] = useState(false);

  // Setting form state
  const [settingKey, setSettingKey] = useState('');
  const [settingValue, setSettingValue] = useState('');
  const [settingDesc, setSettingDesc] = useState('');
  const [savingSetting, setSavingSetting] = useState(false);

  // ML retrain
  const [retraining, setRetraining] = useState(false);

  const flashNotice = (msg: string) => {
    setErrorMsg(null);
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 4000);
  };

  const loadAll = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      // Single parallelized bootstrap request (eliminates 4 redundant round-trips)
      const boot = await fetchAdminBootstrap();
      setUsers(boot.users);
      setCoupons(boot.coupons);
      setSettings(boot.settings);
      setModelRuns(boot.model_runs);
      setActiveAlertsCount(boot.active_alerts_count);
    } catch {
      // Graceful fallback to individual endpoints if backend hasn't restarted yet
      try {
        if (supabase) {
          const [runsRes, alertsRes] = await Promise.all([
            supabase
              .from('model_runs')
              .select('*')
              .order('trained_at', { ascending: false })
              .limit(25),
            supabase
              .from('price_alerts')
              .select('id', { count: 'exact', head: true })
              .eq('is_triggered', false),
          ]);
          if (!runsRes.error) setModelRuns((runsRes.data ?? []) as ModelRunRecord[]);
          if (!alertsRes.error && typeof alertsRes.count === 'number') {
            setActiveAlertsCount(alertsRes.count);
          }
        }

        const [uRes, cRes, sRes] = await Promise.allSettled([
          adminListUsers(),
          adminListCoupons(),
          adminListSettings(),
        ]);

        if (uRes.status === 'fulfilled') setUsers(uRes.value);
        else setErrorMsg(uRes.reason instanceof Error ? uRes.reason.message : 'Unable to load users.');

        if (cRes.status === 'fulfilled') setCoupons(cRes.value);
        if (sRes.status === 'fulfilled') setSettings(sRes.value);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load admin console.');
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (isAdmin) void loadAll();
  }, [isAdmin, loadAll]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.email ?? '').toLowerCase().includes(q) ||
        (u.full_name ?? '').toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q),
    );
  }, [users, userSearch]);

  const openGrantModal = (target: ProfileRecord) => {
    setGrantTarget(target);
    setGrantStatus(target.subscription_status === 'trialing' ? 'trialing' : 'active');
    if (target.pro_expires_at) {
      setGrantMode('custom');
      setCustomExpiry(target.pro_expires_at.slice(0, 10));
    } else {
      setGrantMode('30');
      setCustomExpiry('');
    }
  };

  const handleConfirmGrantPro = async () => {
    if (!grantTarget) return;
    setBusyId(grantTarget.id);
    try {
      const payload: {
        is_pro: boolean;
        days?: number | null;
        pro_expires_at?: string | null;
        subscription_status: 'active' | 'trialing';
      } = {
        is_pro: true,
        subscription_status: grantMode === '7' ? 'trialing' : grantStatus,
      };
      if (grantMode === 'lifetime') {
        payload.days = null;
        payload.pro_expires_at = null;
      } else if (grantMode === 'custom' && customExpiry) {
        payload.pro_expires_at = new Date(`${customExpiry}T23:59:59Z`).toISOString();
      } else {
        payload.days = parseInt(grantMode, 10) || 30;
      }

      const updated = await adminUpdateUserPro(grantTarget.id, payload);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setGrantTarget(null);
      flashNotice(`Updated Pro access for ${updated.email ?? updated.id}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to grant Pro access.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokePro = async (target: ProfileRecord) => {
    setBusyId(target.id);
    try {
      const updated = await adminUpdateUserPro(
        target.id,
        { is_pro: false, subscription_status: 'inactive', pro_expires_at: null },
      );
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      flashNotice(`Revoked Pro access for ${target.email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke Pro.');
    } finally {
      setBusyId(null);
    }
  };

  const handleChangeRole = async (target: ProfileRecord, nextRole: UserRole) => {
    setBusyId(target.id);
    try {
      const updated = await adminUpdateUserRole(target.id, nextRole);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      flashNotice(`Changed role for ${target.email} to ${nextRole}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to change role.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleSuspend = async (target: ProfileRecord) => {
    setBusyId(target.id);
    try {
      const updated = await adminSuspendUser(target.id, !target.is_suspended);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      flashNotice(
        `${updated.is_suspended ? 'Suspended' : 'Unsuspended'} ${target.email}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update suspension status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (target: ProfileRecord) => {
    if (!window.confirm(`Permanently delete user ${target.email ?? target.id}?`)) return;
    setBusyId(target.id);
    try {
      await adminDeleteUser(target.id);
      setUsers((prev) => prev.filter((u) => u.id !== target.id));
      flashNotice(`Deleted user ${target.email}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete user.');
    } finally {
      setBusyId(null);
    }
  };

  // Coupons handlers
  const resetCouponForm = () => {
    setEditingCouponId(null);
    setCouponCode('');
    setCouponDiscount('25');
    setCouponMaxUses('');
    setCouponExpiry('');
  };

  const handleSaveCoupon = async (e: FormEvent) => {
    e.preventDefault();
    setSavingCoupon(true);
    setErrorMsg(null);
    try {
      const payload = {
        code: couponCode.trim().toUpperCase(),
        discount_percent: Math.max(1, Math.min(100, parseInt(couponDiscount, 10) || 10)),
        max_uses: couponMaxUses.trim() ? parseInt(couponMaxUses, 10) : null,
        expires_at: couponExpiry ? new Date(`${couponExpiry}T23:59:59Z`).toISOString() : null,
      };
      if (editingCouponId) {
        const updated = await adminUpdateCoupon(editingCouponId, payload);
        setCoupons((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        flashNotice(`Updated coupon ${updated.code}.`);
      } else {
        const result = await adminCreateCoupon({ ...payload, is_active: true });
        setCoupons((prev) => [result.coupon, ...prev]);
        flashNotice(
          result.paddle_message
            ? `Created coupon ${result.coupon.code} — ${result.paddle_message}`
            : `Created coupon ${result.coupon.code}.`,
        );
      }
      resetCouponForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save coupon.');
    } finally {
      setSavingCoupon(false);
    }
  };

  const handleToggleCoupon = async (c: PromoCouponRecord) => {
    try {
      const updated = await adminUpdateCoupon(c.id, { is_active: !c.is_active });
      setCoupons((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      flashNotice(`Coupon ${c.code} marked ${updated.is_active ? 'active' : 'inactive'}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to toggle coupon.');
    }
  };

  const handleDeleteCoupon = async (c: PromoCouponRecord) => {
    try {
      await adminDeleteCoupon(c.id);
      setCoupons((prev) => prev.filter((row) => row.id !== c.id));
      flashNotice(`Deleted coupon ${c.code}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete coupon.');
    }
  };

  // Settings handlers
  const handleSaveSetting = async (e: FormEvent) => {
    e.preventDefault();
    if (!settingKey.trim()) return;
    setSavingSetting(true);
    setErrorMsg(null);
    try {
      const res = await adminUpsertSetting(
        settingKey.trim(),
        settingValue,
        settingDesc.trim() || null,
      );
      const saved = res.setting;
      setSettings((prev) => {
        let next = [...prev];
        const upsertLocal = (row: PlatformSettingRecord) => {
          const idx = next.findIndex((s) => s.key === row.key);
          if (idx === -1) next.push(row);
          else next[idx] = row;
        };
        upsertLocal(saved);
        if (res.paddle_synced && res.paddle_price_id) {
          upsertLocal({
            key: 'paddle_price_id',
            value: res.paddle_price_id,
            description: `Active Paddle Checkout price ID (synced from pro_monthly_price=$${saved.value})`,
            updated_at: new Date().toISOString(),
          });
        }
        return next.sort((a, b) => a.key.localeCompare(b.key));
      });
      setSettingKey('');
      setSettingValue('');
      setSettingDesc('');
      flashNotice(
        res.paddle_message
          ? `Saved "${saved.key}". ${res.paddle_message}`
          : `Saved setting "${saved.key}".`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save setting.');
    } finally {
      setSavingSetting(false);
    }
  };

  const handleDeleteSetting = async (key: string) => {
    try {
      await adminDeleteSetting(key);
      setSettings((prev) => prev.filter((s) => s.key !== key));
      flashNotice(`Deleted setting "${key}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete setting.');
    }
  };

  const handleTriggerRetrain = async () => {
    setRetraining(true);
    setErrorMsg(null);
    try {
      const res = await triggerMlRetrain();
      flashNotice(`Retrain accepted (Job ${res.job_id}): ${res.message}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Retrain trigger failed.');
    } finally {
      setRetraining(false);
    }
  };

  if (authLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="h-40 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      </div>
    );
  }

  if (!user || !isAdmin) {
    return (
      <>
        <Helmet>
          <title>Access Denied · AlphaDesk Admin</title>
        </Helmet>
        <section className="mx-auto max-w-lg px-4 py-24 text-center sm:px-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-9 shadow-card">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-red-200 bg-red-50 text-red-600">
              <Lock className="h-5 w-5" />
            </span>
            <h1 className="mt-5 font-display text-2xl font-bold text-slate-900">
              Access Denied
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              {user
                ? `Your account (${user.email}) requires admin or super_admin role to access this console.`
                : 'Sign in with an administrator account to access AlphaDesk operations.'}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <Link
                to={user ? '/dashboard' : '/login?redirect=/admin'}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                {user ? 'Go to Dashboard' : 'Sign In'}
              </Link>
              <Link
                to="/"
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Markets
              </Link>
            </div>
          </div>
        </section>
      </>
    );
  }

  const proCount = users.filter((u) => u.is_pro).length;
  const activeCouponsCount = coupons.filter((c) => c.is_active).length;
  const latestRun = modelRuns[0] ?? null;
  const displayVersion = latestRun?.version
    ? `v${latestRun.version}`
    : health?.model?.version
      ? `v${health.model.version}`
      : 'v2.0.0';
  const displayAuc = latestRun?.roc_auc ?? health?.model?.metrics?.roc_auc ?? null;
  const freeQuotaVal =
    settings.find((s) => s.key === 'free_daily_analysis_limit')?.value ?? '3';

  const TABS: Array<{ id: AdminTab; label: string; icon: typeof Users; count?: number }> = [
    { id: 'users', label: 'Users Management', icon: Users, count: users.length },
    { id: 'coupons', label: 'Promo Coupons', icon: Tag, count: coupons.length },
    { id: 'settings', label: 'Platform Settings', icon: Settings, count: settings.length },
    { id: 'ml', label: 'ML Engine & Runs', icon: Cpu, count: modelRuns.length },
  ];

  return (
    <>
      <Helmet>
        <title>{isSuperAdmin ? 'Super Admin Console' : 'Admin Console'} · AlphaDesk</title>
      </Helmet>

      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        {/* Header */}
        <section className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-6 shadow-card lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
              <Shield className="h-3 w-3" />
              {isSuperAdmin ? 'Super Admin' : 'Admin'}
            </div>
            <h1 className="mt-2 font-display text-2xl font-extrabold tracking-tight text-slate-900">
              AlphaDesk Control Center
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Signed in as {user.email} · All mutations execute safely through FastAPI <code className="font-mono">service_role</code>.
            </p>
          </div>

          <div className="flex w-full sm:w-auto sm:items-center">
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 sm:w-auto"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              Reload
            </button>
          </div>
        </section>

        {/* KPI Cards */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-card">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-500">
              <span>Total Users</span>
              <Users className="h-4 w-4 text-slate-400" />
            </div>
            <p className="tabular-nums-mono mt-2.5 text-2xl font-bold text-slate-900">
              {users.length}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {activeAlertsCount} active alerts
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-card">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-500">
              <span>Pro / Trial</span>
              <Sparkles className="h-4 w-4 text-indigo-500" />
            </div>
            <p className="tabular-nums-mono mt-2.5 text-2xl font-bold text-indigo-700">
              {proCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">Active entitlements</p>
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-card">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-500">
              <span>Active Coupons</span>
              <Tag className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="tabular-nums-mono mt-2.5 text-2xl font-bold text-slate-900">
              {activeCouponsCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Free daily quota: {freeQuotaVal}/day
            </p>
          </div>

          <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-card">
            <div className="flex items-center justify-between text-xs font-medium uppercase tracking-wider text-slate-500">
              <span>ML Model</span>
              <Cpu className="h-4 w-4 text-indigo-500" />
            </div>
            <p className="tabular-nums-mono mt-2.5 text-2xl font-bold text-slate-900">
              {displayVersion}
            </p>
            <p className="mt-1 tabular-nums-mono text-xs text-slate-500">
              ROC-AUC {displayAuc !== null ? displayAuc.toFixed(4) : '—'}
            </p>
          </div>
        </section>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {notice && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Tab Navigation */}
        <div
          className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-slate-100/80 p-1 no-scrollbar"
          role="tablist"
        >
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all',
                  active
                    ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900',
                )}
              >
                <Icon className={cn('h-3.5 w-3.5', active ? 'text-indigo-600' : 'text-slate-400')} />
                {t.label}
                {t.count !== undefined && (
                  <span className="tabular-nums-mono rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* TAB 1: USERS MANAGEMENT */}
        {activeTab === 'users' && (
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
            <div className="flex flex-col gap-3 border-b border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Users Management
                </h2>
                <p className="text-xs text-slate-500">
                  Grant Free Pro / Trial windows, edit expiry dates, change roles, suspend, or delete users.
                </p>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search email, name, role..."
                  className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none sm:w-64"
                />
              </div>
            </div>

            <div className="w-full overflow-x-auto -mx-2 px-2">
              <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 pl-6 pr-3">User</th>
                    <th className="px-3 py-3">Role</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Pro Expiry</th>
                    <th className="px-3 py-3 text-right">Daily Quota</th>
                    <th className="py-3 pl-3 pr-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading && users.length === 0 ? (
                    Array.from({ length: 4 }).map((_, idx) => (
                      <tr key={idx} className="animate-pulse">
                        <td className="py-4 pl-6 pr-3">
                          <div className="h-3.5 w-32 rounded bg-slate-100" />
                          <div className="mt-1.5 h-3 w-44 rounded bg-slate-100" />
                        </td>
                        <td className="px-3 py-4"><div className="h-6 w-20 rounded bg-slate-100" /></td>
                        <td className="px-3 py-4"><div className="h-5 w-14 rounded-full bg-slate-100" /></td>
                        <td className="px-3 py-4"><div className="h-3.5 w-24 rounded bg-slate-100" /></td>
                        <td className="px-3 py-4"><div className="ml-auto h-3.5 w-12 rounded bg-slate-100" /></td>
                        <td className="py-4 pl-3 pr-6"><div className="ml-auto h-7 w-32 rounded-lg bg-slate-100" /></td>
                      </tr>
                    ))
                  ) : filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-10 text-center text-slate-400">
                        No users found matching your search.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => {
                      const statusLabel = u.is_suspended
                        ? 'Suspended'
                        : u.subscription_status === 'trialing' && u.is_pro
                          ? 'Trial'
                          : u.is_pro
                            ? 'Pro'
                            : 'Free';
                      const statusClass = u.is_suspended
                        ? 'border-red-200 bg-red-50 text-red-700'
                        : statusLabel === 'Trial'
                          ? 'border-amber-200 bg-amber-50 text-amber-700'
                          : u.is_pro
                            ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                            : 'border-slate-200 bg-slate-50 text-slate-600';
                      const isOwner = (u.email || '').toLowerCase() === 'mukituislamnishat@gmail.com';
                      return (
                        <tr key={u.id} className="hover:bg-slate-50/60">
                          <td className="py-3.5 pl-6 pr-3">
                            <p className="font-semibold text-slate-900">
                              {u.full_name || '—'}
                              {isOwner && (
                                <span className="ml-2 rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[9px] uppercase text-white">
                                  Owner
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500">{u.email}</p>
                          </td>
                          <td className="px-3 py-3.5">
                            <select
                              value={u.role}
                              disabled={busyId === u.id || isOwner}
                              onChange={(e) => void handleChangeRole(u, e.target.value as UserRole)}
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 focus:border-indigo-400 focus:outline-none disabled:opacity-60"
                            >
                              <option value="user">user</option>
                              <option value="admin">admin</option>
                              <option value="super_admin">super_admin</option>
                            </select>
                          </td>
                          <td className="px-3 py-3.5">
                            <span className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', statusClass)}>
                              {statusLabel}
                            </span>
                          </td>
                          <td className="px-3 py-3.5 tabular-nums-mono text-slate-600">
                            {u.is_pro ? formatShortDate(u.pro_expires_at) : '—'}
                          </td>
                          <td className="px-3 py-3.5 text-right tabular-nums-mono font-semibold text-slate-700">
                            {u.is_pro ? 'Unlimited' : `${u.daily_analyses_count ?? 0}/${freeQuotaVal}`}
                          </td>
                          <td className="py-3.5 pl-3 pr-6 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === u.id}
                                onClick={() => openGrantModal(u)}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                              >
                                <Calendar className="h-3 w-3" />
                                {u.is_pro ? 'Edit Expiry' : 'Grant Pro'}
                              </button>

                              {u.is_pro && !isOwner && (
                                <button
                                  type="button"
                                  disabled={busyId === u.id}
                                  onClick={() => void handleRevokePro(u)}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Revoke
                                </button>
                              )}

                              {!isOwner && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyId === u.id}
                                    onClick={() => void handleToggleSuspend(u)}
                                    title={u.is_suspended ? 'Unsuspend' : 'Suspend'}
                                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-100"
                                  >
                                    <Ban className="h-3 w-3" />
                                    {u.is_suspended ? 'Restore' : 'Suspend'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyId === u.id}
                                    onClick={() => void handleDeleteUser(u)}
                                    title="Delete user"
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              )}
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
        )}

        {/* TAB 2: PROMO COUPONS CRUD */}
        {activeTab === 'coupons' && (
          <section className="space-y-4">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 px-4 py-2.5 text-xs text-slate-600">
              Coupons automatically sync to Paddle Checkout when{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-indigo-700 ring-1 ring-indigo-100">
                PADDLE_API_KEY
              </code>{' '}
              is set on Render; otherwise create the matching code in{' '}
              <strong className="text-slate-800">Paddle → Catalog → Discounts</strong>.
            </div>
            <form
              onSubmit={(e) => void handleSaveCoupon(e)}
              className="grid gap-3 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card sm:grid-cols-12"
            >
              <div className="sm:col-span-3">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Promo Code
                </label>
                <input
                  required
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                  placeholder="LAUNCH50"
                  className="tabular-nums-mono mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-xs font-bold uppercase text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Discount %
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  required
                  value={couponDiscount}
                  onChange={(e) => setCouponDiscount(e.target.value)}
                  className="tabular-nums-mono mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Max Uses
                </label>
                <input
                  type="number"
                  min={1}
                  value={couponMaxUses}
                  onChange={(e) => setCouponMaxUses(e.target.value)}
                  placeholder="Unlimited"
                  className="tabular-nums-mono mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Expires At
                </label>
                <input
                  type="date"
                  value={couponExpiry}
                  onChange={(e) => setCouponExpiry(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex items-end gap-2 sm:col-span-2">
                <button
                  type="submit"
                  disabled={savingCoupon}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {editingCouponId ? 'Update' : 'Add'}
                </button>
                {editingCouponId && (
                  <button
                    type="button"
                    onClick={resetCouponForm}
                    className="h-9 rounded-lg border border-slate-200 px-2.5 text-slate-500 hover:bg-slate-50"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </form>

            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
              <div className="w-full overflow-x-auto -mx-2 px-2">
                <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-3 pl-6 pr-3">Code</th>
                      <th className="px-3 py-3 text-right">Discount</th>
                      <th className="px-3 py-3 text-right">Usage</th>
                      <th className="px-3 py-3">Expires</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="py-3 pl-3 pr-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {coupons.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-6 py-10 text-center text-slate-400">
                          No promo coupons created yet.
                        </td>
                      </tr>
                    ) : (
                      coupons.map((c) => (
                        <tr key={c.id} className="hover:bg-slate-50/60">
                          <td className="py-3.5 pl-6 pr-3 font-mono font-bold text-slate-900">
                            {c.code}
                          </td>
                          <td className="px-3 py-3.5 text-right tabular-nums-mono font-semibold text-emerald-700">
                            {c.discount_percent}% OFF
                          </td>
                          <td className="px-3 py-3.5 text-right tabular-nums-mono text-slate-700">
                            {c.used_count} / {c.max_uses ?? '∞'}
                          </td>
                          <td className="px-3 py-3.5 tabular-nums-mono text-slate-600">
                            {c.expires_at ? formatShortDate(c.expires_at) : 'Never'}
                          </td>
                          <td className="px-3 py-3.5">
                            <button
                              type="button"
                              onClick={() => void handleToggleCoupon(c)}
                              className={cn(
                                'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                                c.is_active
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : 'border-slate-200 bg-slate-50 text-slate-500',
                              )}
                            >
                              {c.is_active ? 'Active' : 'Inactive'}
                            </button>
                          </td>
                          <td className="py-3.5 pl-3 pr-6 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCouponId(c.id);
                                  setCouponCode(c.code);
                                  setCouponDiscount(String(c.discount_percent));
                                  setCouponMaxUses(c.max_uses ? String(c.max_uses) : '');
                                  setCouponExpiry(c.expires_at ? c.expires_at.slice(0, 10) : '');
                                }}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteCoupon(c)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* TAB 3: PLATFORM SETTINGS CRUD */}
        {activeTab === 'settings' && (
          <section className="space-y-4">
            <form
              onSubmit={(e) => void handleSaveSetting(e)}
              className="grid gap-3 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-card sm:grid-cols-12"
            >
              <div className="sm:col-span-3">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Setting Key
                </label>
                <input
                  required
                  value={settingKey}
                  onChange={(e) => setSettingKey(e.target.value)}
                  placeholder="free_daily_analysis_limit"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Value
                </label>
                <input
                  required
                  value={settingValue}
                  onChange={(e) => setSettingValue(e.target.value)}
                  placeholder="3"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 font-mono text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Description
                </label>
                <input
                  value={settingDesc}
                  onChange={(e) => setSettingDesc(e.target.value)}
                  placeholder="Optional admin note"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex items-end sm:col-span-2">
                <button
                  type="submit"
                  disabled={savingSetting}
                  className="inline-flex h-9 w-full items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Save
                </button>
              </div>
            </form>

            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
              <div className="w-full overflow-x-auto -mx-2 px-2">
                <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <th className="py-3 pl-6 pr-3">Key</th>
                      <th className="px-3 py-3">Value</th>
                      <th className="px-3 py-3">Description</th>
                      <th className="px-3 py-3">Updated</th>
                      <th className="py-3 pl-3 pr-6 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {settings.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-6 py-10 text-center text-slate-400">
                          No settings loaded yet. Run the updated <code className="font-mono">supabase/schema.sql</code> migration.
                        </td>
                      </tr>
                    ) : (
                      settings.map((s) => (
                        <tr key={s.key} className="hover:bg-slate-50/60">
                          <td className="py-3.5 pl-6 pr-3 font-mono font-bold text-slate-900">
                            {s.key}
                          </td>
                          <td className="px-3 py-3.5 font-mono font-semibold text-indigo-700">
                            {s.value}
                          </td>
                          <td className="px-3 py-3.5 text-slate-600">
                            {s.description || '—'}
                          </td>
                          <td className="px-3 py-3.5 text-slate-500">
                            {formatRelativeTime(s.updated_at)}
                          </td>
                          <td className="py-3.5 pl-3 pr-6 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSettingKey(s.key);
                                  setSettingValue(s.value);
                                  setSettingDesc(s.description || '');
                                }}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteSetting(s.key)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {/* TAB 4: ML ENGINE & MODEL RUNS */}
        {activeTab === 'ml' && (
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  ML Model Runs History
                </h2>
                <p className="text-xs text-slate-500">
                  Chronological audit log from <code className="font-mono">public.model_runs</code>.
                </p>
              </div>
              <button
                type="button"
                disabled={retraining}
                onClick={() => void handleTriggerRetrain()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
              >
                <Play className="h-3.5 w-3.5" />
                {retraining ? 'Triggering...' : 'Trigger Retrain'}
              </button>
            </div>

            <div className="w-full overflow-x-auto -mx-2 px-2">
              <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <th className="py-3 pl-6 pr-3">Model</th>
                    <th className="px-3 py-3">Version</th>
                    <th className="px-3 py-3 text-right">ROC-AUC</th>
                    <th className="px-3 py-3 text-right">Accuracy</th>
                    <th className="px-3 py-3 text-right">Precision</th>
                    <th className="px-3 py-3 text-right">Recall</th>
                    <th className="px-3 py-3 text-right">Samples</th>
                    <th className="py-3 pl-3 pr-6 text-right">Trained</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {modelRuns.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-6 py-10 text-center text-slate-400">
                        No runs recorded yet. Run <code className="font-mono">python -m backend.ml.train_model --log-run</code>.
                      </td>
                    </tr>
                  ) : (
                    modelRuns.map((run) => (
                      <tr key={run.id} className="hover:bg-slate-50/60">
                        <td className="py-3.5 pl-6 pr-3 font-semibold text-slate-900">
                          {run.model_name}
                        </td>
                        <td className="px-3 py-3.5 font-mono text-indigo-700">v{run.version}</td>
                        <td className="px-3 py-3.5 text-right tabular-nums-mono font-semibold text-indigo-700">
                          {run.roc_auc !== null ? run.roc_auc.toFixed(4) : '—'}
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums-mono text-slate-700">
                          {run.accuracy !== null ? `${(run.accuracy * 100).toFixed(1)}%` : '—'}
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums-mono text-emerald-700">
                          {run.precision_score !== null ? `${(run.precision_score * 100).toFixed(1)}%` : '—'}
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums-mono text-slate-600">
                          {run.recall_score !== null ? `${(run.recall_score * 100).toFixed(1)}%` : '—'}
                        </td>
                        <td className="px-3 py-3.5 text-right tabular-nums-mono text-slate-600">
                          {run.samples_count !== null ? run.samples_count.toLocaleString('en-US') : '—'}
                        </td>
                        <td className="py-3.5 pl-3 pr-6 text-right text-slate-500">
                          {formatRelativeTime(run.trained_at)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {/* GRANT PRO / EDIT EXPIRY MODAL */}
      {grantTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-elevated">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Grant / Edit Pro Access
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">{grantTarget.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setGrantTarget(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-3 gap-2">
              {(
                [
                  ['7', '7d Trial'],
                  ['30', '30 Days'],
                  ['90', '90 Days'],
                  ['365', '365 Days'],
                  ['lifetime', 'Lifetime'],
                  ['custom', 'Custom Date'],
                ] as Array<[typeof grantMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setGrantMode(mode)}
                  className={cn(
                    'rounded-lg border px-2 py-2 text-xs font-semibold transition',
                    grantMode === mode
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {grantMode === 'custom' && (
              <label className="mt-4 block">
                <span className="text-xs font-semibold text-slate-700">Expiry Date</span>
                <input
                  type="date"
                  value={customExpiry}
                  onChange={(e) => setCustomExpiry(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900"
                />
              </label>
            )}

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setGrantStatus('active')}
                className={cn(
                  'flex-1 rounded-lg border py-1.5 text-xs font-semibold',
                  grantStatus === 'active'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 text-slate-600',
                )}
              >
                Status: Active Pro
              </button>
              <button
                type="button"
                onClick={() => setGrantStatus('trialing')}
                className={cn(
                  'flex-1 rounded-lg border py-1.5 text-xs font-semibold',
                  grantStatus === 'trialing'
                    ? 'border-amber-300 bg-amber-50 text-amber-700'
                    : 'border-slate-200 text-slate-600',
                )}
              >
                Status: Trial
              </button>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setGrantTarget(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyId === grantTarget.id || (grantMode === 'custom' && !customExpiry)}
                onClick={() => void handleConfirmGrantPro()}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {busyId === grantTarget.id ? 'Saving...' : 'Save Access'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
