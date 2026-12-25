export type SignalLabel = 'STRONG BUY' | 'BUY' | 'HOLD' | 'SELL' | 'STRONG SELL';

export type SignalFilter = 'ALL' | 'BULLISH' | 'STRONG BUY' | 'BUY' | 'NEUTRAL' | 'SELL';

export type StockSortField =
  | 'confluence_score'
  | 'ml_bullish_prob'
  | 'change_percent'
  | 'market_cap'
  | 'ticker';

export type SortOrder = 'asc' | 'desc';

export type ChartPeriod = '1d' | '1mo' | '3mo' | '6mo' | '1y' | '2y';

export interface ConfluenceBreakdown {
  trend: number;
  momentum: number;
  structure: number;
  strength: number;
  volume: number;
}

export interface TechnicalIndicators {
  rsi_14?: number;
  macd?: number;
  macd_signal?: number;
  macd_hist?: number;
  bb_upper?: number;
  bb_mid?: number;
  bb_lower?: number;
  ema_20?: number;
  ema_50?: number;
  ema_200?: number;
  sma_50?: number;
  sma_200?: number;
  atr_14?: number;
  adx_14?: number;
  plus_di_14?: number;
  minus_di_14?: number;
  stoch_k?: number;
  stoch_d?: number;
  obv?: number;
  pivot_point?: number;
  support_s1?: number;
  support_s2?: number;
  resistance_r1?: number;
  resistance_r2?: number;
  volume_ratio?: number;
  confluence_breakdown?: ConfluenceBreakdown;
}

export interface StockRecord {
  ticker: string;
  company_name: string;
  sector: string;
  industry: string | null;
  current_price: number | null;
  change_percent: number | null;
  volume: number | null;
  market_cap: number | null;
  confluence_score: number | null;
  ml_bullish_prob: number | null;
  signal_label: SignalLabel | null;
  support_level: number | null;
  resistance_level: number | null;
  pivot_point: number | null;
  indicators_json: TechnicalIndicators;
  executive_summary: string | null;
  updated_at: string | null;
}

export interface StockListResponse {
  source: 'supabase' | 'universe_fallback' | string;
  count: number;
  sectors: string[];
  data: StockRecord[];
}

export interface OHLCVPoint {
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number;
  ema_20: number | null;
  ema_50: number | null;
  sma_200: number | null;
  bb_upper: number | null;
  bb_lower: number | null;
  rsi_14: number | null;
  macd: number | null;
  macd_signal: number | null;
}

export interface StockLevels {
  pivot_point: number;
  support_s1: number;
  support_s2: number;
  resistance_r1: number;
  resistance_r2: number;
}

export interface StockDetailResponse {
  ticker: string;
  company_name: string;
  sector: string;
  industry: string;
  current_price: number;
  change: number;
  change_percent: number;
  volume: number;
  market_cap: number | null;
  confluence_score: number;
  confluence_breakdown: ConfluenceBreakdown;
  ml_bullish_prob: number | null;
  signal_label: SignalLabel;
  pivot_point: number;
  support_level: number;
  resistance_level: number;
  levels: StockLevels;
  indicators: TechnicalIndicators;
  executive_summary: string;
  model_loaded: boolean;
  period: ChartPeriod;
  ohlcv: OHLCVPoint[];
  updated_at: string;
  cached?: boolean;
}

export interface ModelMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  roc_auc: number;
  high_confidence_threshold?: number;
  high_confidence_precision?: number;
  high_confidence_recall?: number;
  high_confidence_coverage_pct?: number;
  baseline_majority_acc?: number;
  positive_rate?: number;
  oof_samples?: number;
}

export interface HealthResponse {
  status: string;
  app: string;
  domain: string;
  timestamp: string;
  model: {
    loaded: boolean;
    name: string | null;
    version: string | null;
    trained_at: string | null;
    feature_count: number;
    high_confidence_threshold?: number | null;
    metrics: ModelMetrics | null;
  };
  supabase: {
    configured: boolean;
    admin_configured: boolean;
  };
  groq?: {
    configured: boolean;
    model: string;
  };
  universe_size: number;
  sectors: string[];
}

export type AiVerdict = 'STRONG BUY' | 'BUY' | 'HOLD / WAIT' | 'SELL' | 'STRONG SELL';

export interface AiBriefResponse {
  ticker: string;
  verdict: AiVerdict;
  action_headline: string;
  entry_zone: string;
  stop_loss: string;
  target_1: string;
  target_2: string;
  ai_summary: string;
  risk_note: string;
  source: 'groq' | 'deterministic_fallback' | string;
  model: string;
  generated_at: string;
  cached?: boolean;
}

export interface StockQueryParams {
  signal?: SignalLabel;
  sector?: string;
  search?: string;
  min_score?: number;
  sort_by?: StockSortField;
  order?: SortOrder;
  limit?: number;
}

export interface PriceAlertRecord {
  id: string;
  user_id: string;
  ticker: string;
  target_price: number;
  condition: 'above' | 'below' | 'crosses_above' | 'crosses_below';
  is_triggered: boolean;
  triggered_at: string | null;
  created_at: string;
}

export type UserRole = 'user' | 'admin' | 'super_admin' | 'analyst';

export interface ProfileRecord {
  id: string;
  email: string | null;
  full_name: string | null;
  role: UserRole;
  is_pro: boolean;
  pro_expires_at?: string | null;
  is_suspended?: boolean;
  daily_analyses_count?: number;
  daily_analyses_date?: string | null;
  paddle_customer_id?: string | null;
  paddle_subscription_id?: string | null;
  subscription_status: string;
  created_at: string;
  updated_at: string;
}

export interface PromoCouponRecord {
  id: string;
  code: string;
  discount_percent: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  is_active: boolean;
  created_at: string;
}

export interface PlatformSettingRecord {
  key: string;
  value: string;
  description: string | null;
  updated_at: string;
}

export interface WatchlistWithStock {
  id: string;
  user_id: string;
  ticker: string;
  created_at: string;
  stocks: StockRecord | null;
}

export interface ModelRunRecord {
  id: string;
  model_name: string;
  version: string;
  accuracy: number | null;
  precision_score: number | null;
  recall_score: number | null;
  roc_auc: number | null;
  samples_count: number | null;
  trained_at: string;
}
