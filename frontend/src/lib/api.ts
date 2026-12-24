import type {
  AiBriefResponse,
  ChartPeriod,
  HealthResponse,
  PlatformSettingRecord,
  ProfileRecord,
  PromoCouponRecord,
  StockDetailResponse,
  StockListResponse,
  StockQueryParams,
  UserRole,
} from '../types/stock';

const API_BASE_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(
  /\/+$/,
  '',
);

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  });

  if (!response.ok) {
    let message = `API request failed (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body?.detail) message = body.detail;
    } catch {
      // ignore non-JSON error body
    }
    throw new ApiError(message, response.status);
  }

  return (await response.json()) as T;
}

export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health', signal);
}

export async function getStocks(
  params: StockQueryParams = {},
  signal?: AbortSignal,
): Promise<StockListResponse> {
  const query = new URLSearchParams();
  if (params.signal) query.set('signal', params.signal);
  if (params.sector) query.set('sector', params.sector);
  if (params.search) query.set('search', params.search);
  if (params.min_score !== undefined) query.set('min_score', String(params.min_score));
  if (params.sort_by) query.set('sort_by', params.sort_by);
  if (params.order) query.set('order', params.order);
  if (params.limit !== undefined) query.set('limit', String(params.limit));

  const qs = query.toString();
  return requestJson<StockListResponse>(`/api/stocks${qs ? `?${qs}` : ''}`, signal);
}

export async function getStockDetail(
  ticker: string,
  options: { period?: ChartPeriod; refresh?: boolean; signal?: AbortSignal } = {},
): Promise<StockDetailResponse> {
  const normalized = encodeURIComponent(ticker.trim().toUpperCase().replace('.', '-'));
  const query = new URLSearchParams();
  if (options.period) query.set('period', options.period);
  if (options.refresh) query.set('refresh', 'true');
  const qs = query.toString();
  return requestJson<StockDetailResponse>(
    `/api/stock/${normalized}${qs ? `?${qs}` : ''}`,
    options.signal,
  );
}

function buildAdminHeaders(adminKey?: string, includeJson = false): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (includeJson) headers['Content-Type'] = 'application/json';
  if (adminKey?.trim()) headers['X-Admin-Key'] = adminKey.trim();
  return headers;
}

async function parseError(response: Response, fallback: string): Promise<ApiError> {
  let msg = `${fallback} (${response.status})`;
  try {
    const err = (await response.json()) as { detail?: string };
    if (err.detail) msg = err.detail;
  } catch {
    // ignore
  }
  return new ApiError(msg, response.status);
}

export async function toggleWatchlistRemote(
  userId: string,
  ticker: string,
): Promise<{ saved: boolean; ticker: string; message: string }> {
  const response = await fetch(`${API_BASE_URL}/api/watchlist/toggle`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId, ticker }),
  });
  if (!response.ok) throw await parseError(response, 'Failed to update watchlist');
  return (await response.json()) as { saved: boolean; ticker: string; message: string };
}

export async function getStockAiBrief(
  ticker: string,
  refresh = false,
): Promise<AiBriefResponse> {
  const normalized = encodeURIComponent(ticker.trim().toUpperCase().replace('.', '-'));
  const qs = refresh ? '?refresh=true' : '';
  const response = await fetch(`${API_BASE_URL}/api/stock/${normalized}/ai-brief${qs}`, {
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw await parseError(response, 'Failed to generate AI brief');
  return (await response.json()) as AiBriefResponse;
}

export async function getPublicSettings(): Promise<Record<string, string>> {
  const response = await fetch(`${API_BASE_URL}/api/settings`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw await parseError(response, 'Failed to load settings');
  const body = (await response.json()) as { settings: Record<string, string> };
  return body.settings ?? {};
}

export async function consumeQuotaRemote(userId: string): Promise<{
  persisted: boolean;
  allowed: boolean;
  unlimited?: boolean;
  count?: number;
  limit?: number;
}> {
  const response = await fetch(`${API_BASE_URL}/api/quota/consume`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId }),
  });
  if (!response.ok) throw await parseError(response, 'Quota update failed');
  return (await response.json()) as {
    persisted: boolean;
    allowed: boolean;
    unlimited?: boolean;
    count?: number;
    limit?: number;
  };
}

export async function adminListUsers(
  adminKey?: string,
  search?: string,
): Promise<ProfileRecord[]> {
  const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  const response = await fetch(`${API_BASE_URL}/api/admin/users${qs}`, {
    method: 'GET',
    headers: buildAdminHeaders(adminKey),
  });
  if (!response.ok) throw await parseError(response, 'Failed to load users');
  const body = (await response.json()) as { data: ProfileRecord[] };
  return body.data ?? [];
}

export async function adminUpdateUserPro(
  userId: string,
  payload: {
    is_pro: boolean;
    days?: number | null;
    pro_expires_at?: string | null;
    subscription_status?: 'active' | 'trialing' | 'inactive' | 'canceled';
  },
  adminKey?: string,
): Promise<ProfileRecord> {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/users/${encodeURIComponent(userId)}/pro`,
    {
      method: 'PATCH',
      headers: buildAdminHeaders(adminKey, true),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw await parseError(response, 'Failed to update Pro status');
  const body = (await response.json()) as { profile: ProfileRecord };
  return body.profile;
}

export async function adminUpdateUserRole(
  userId: string,
  role: UserRole,
  adminKey?: string,
): Promise<ProfileRecord> {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/users/${encodeURIComponent(userId)}/role`,
    {
      method: 'PATCH',
      headers: buildAdminHeaders(adminKey, true),
      body: JSON.stringify({ role }),
    },
  );
  if (!response.ok) throw await parseError(response, 'Failed to update role');
  const body = (await response.json()) as { profile: ProfileRecord };
  return body.profile;
}

export async function adminSuspendUser(
  userId: string,
  isSuspended: boolean,
  adminKey?: string,
): Promise<ProfileRecord> {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/users/${encodeURIComponent(userId)}/suspend`,
    {
      method: 'PATCH',
      headers: buildAdminHeaders(adminKey, true),
      body: JSON.stringify({ is_suspended: isSuspended }),
    },
  );
  if (!response.ok) throw await parseError(response, 'Failed to update suspension');
  const body = (await response.json()) as { profile: ProfileRecord };
  return body.profile;
}

export async function adminDeleteUser(userId: string, adminKey?: string): Promise<void> {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
      headers: buildAdminHeaders(adminKey),
    },
  );
  if (!response.ok) throw await parseError(response, 'Failed to delete user');
}

// --- Promo Coupons CRUD ---

export async function adminListCoupons(adminKey?: string): Promise<PromoCouponRecord[]> {
  const response = await fetch(`${API_BASE_URL}/api/admin/coupons`, {
    method: 'GET',
    headers: buildAdminHeaders(adminKey),
  });
  if (!response.ok) throw await parseError(response, 'Failed to load coupons');
  const body = (await response.json()) as { data: PromoCouponRecord[] };
  return body.data ?? [];
}

export async function adminCreateCoupon(
  payload: {
    code: string;
    discount_percent: number;
    max_uses?: number | null;
    expires_at?: string | null;
    is_active?: boolean;
  },
  adminKey?: string,
): Promise<PromoCouponRecord> {
  const response = await fetch(`${API_BASE_URL}/api/admin/coupons`, {
    method: 'POST',
    headers: buildAdminHeaders(adminKey, true),
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw await parseError(response, 'Failed to create coupon');
  const body = (await response.json()) as { coupon: PromoCouponRecord };
  return body.coupon;
}

export async function adminUpdateCoupon(
  couponId: string,
  payload: Partial<{
    code: string;
    discount_percent: number;
    max_uses: number | null;
    expires_at: string | null;
    is_active: boolean;
  }>,
  adminKey?: string,
): Promise<PromoCouponRecord> {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/coupons/${encodeURIComponent(couponId)}`,
    {
      method: 'PATCH',
      headers: buildAdminHeaders(adminKey, true),
      body: JSON.stringify(payload),
    },
  );
  if (!response.ok) throw await parseError(response, 'Failed to update coupon');
  const body = (await response.json()) as { coupon: PromoCouponRecord };
  return body.coupon;
}

export async function adminDeleteCoupon(couponId: string, adminKey?: string): Promise<void> {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/coupons/${encodeURIComponent(couponId)}`,
    {
      method: 'DELETE',
      headers: buildAdminHeaders(adminKey),
    },
  );
  if (!response.ok) throw await parseError(response, 'Failed to delete coupon');
}

// --- Platform Settings CRUD ---

export async function adminListSettings(adminKey?: string): Promise<PlatformSettingRecord[]> {
  const response = await fetch(`${API_BASE_URL}/api/admin/settings`, {
    method: 'GET',
    headers: buildAdminHeaders(adminKey),
  });
  if (!response.ok) throw await parseError(response, 'Failed to load platform settings');
  const body = (await response.json()) as { data: PlatformSettingRecord[] };
  return body.data ?? [];
}

export async function adminUpsertSetting(
  key: string,
  value: string,
  description?: string | null,
  adminKey?: string,
): Promise<PlatformSettingRecord> {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/settings/${encodeURIComponent(key)}`,
    {
      method: 'PUT',
      headers: buildAdminHeaders(adminKey, true),
      body: JSON.stringify({ value, description: description ?? null }),
    },
  );
  if (!response.ok) throw await parseError(response, 'Failed to save setting');
  const body = (await response.json()) as { setting: PlatformSettingRecord };
  return body.setting;
}

export async function adminDeleteSetting(key: string, adminKey?: string): Promise<void> {
  const response = await fetch(
    `${API_BASE_URL}/api/admin/settings/${encodeURIComponent(key)}`,
    {
      method: 'DELETE',
      headers: buildAdminHeaders(adminKey),
    },
  );
  if (!response.ok) throw await parseError(response, 'Failed to delete setting');
}

export interface RetrainResponse {
  status: string;
  job_id: string;
  mode: string;
  auth_enforced: boolean;
  message: string;
  queued_at: string;
}

export async function triggerMlRetrain(
  adminKey: string,
  params: { years?: number; horizon?: number; target_pct?: number; log_run?: boolean } = {},
): Promise<RetrainResponse> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  if (adminKey.trim()) headers['X-Admin-Key'] = adminKey.trim();

  const response = await fetch(`${API_BASE_URL}/api/ml/retrain`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      years: params.years ?? 5,
      horizon: params.horizon ?? 5,
      target_pct: params.target_pct ?? 0.03,
      log_run: params.log_run ?? true,
    }),
  });
  if (!response.ok) {
    let msg = `Retrain request failed (${response.status})`;
    try {
      const err = (await response.json()) as { detail?: string };
      if (err.detail) msg = err.detail;
    } catch {
      // ignore
    }
    throw new ApiError(msg, response.status);
  }
  return (await response.json()) as RetrainResponse;
}
