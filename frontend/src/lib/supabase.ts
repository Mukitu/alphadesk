import {
  createClient,
  type RealtimeChannel,
  type RealtimePostgresChangesPayload,
} from '@supabase/supabase-js';
import type { PriceAlertRecord, StockRecord } from '../types/stock';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    })
  : null;

export interface StockRealtimeCallbacks {
  onUpsert?: (stock: StockRecord) => void;
  onDelete?: (ticker: string) => void;
  onStatusChange?: (status: string) => void;
}

/**
 * Subscribe to real-time INSERT / UPDATE / DELETE events on `public.stocks`.
 * Returns an unsubscribe cleanup function safe to invoke from `useEffect`.
 */
export function subscribeToStocks(callbacks: StockRealtimeCallbacks): () => void {
  if (!supabase) {
    callbacks.onStatusChange?.('DISCONNECTED');
    return () => {};
  }

  const channel: RealtimeChannel = supabase
    .channel('alphadesk-stocks-feed')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'stocks' },
      (payload: RealtimePostgresChangesPayload<StockRecord>) => {
        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
          if (payload.new && 'ticker' in payload.new) {
            callbacks.onUpsert?.(payload.new as StockRecord);
          }
        } else if (payload.eventType === 'DELETE') {
          const oldRow = payload.old as Partial<StockRecord> | null;
          if (oldRow?.ticker) {
            callbacks.onDelete?.(oldRow.ticker);
          }
        }
      },
    )
    .subscribe((status) => {
      callbacks.onStatusChange?.(status);
    });

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Subscribe to user-scoped real-time events on `public.price_alerts`.
 */
export function subscribeToPriceAlerts(
  userId: string,
  onChange: (payload: RealtimePostgresChangesPayload<PriceAlertRecord>) => void,
): () => void {
  if (!supabase || !userId) {
    return () => {};
  }

  const channel = supabase
    .channel(`alphadesk-alerts-${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'price_alerts',
        filter: `user_id=eq.${userId}`,
      },
      onChange,
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

/**
 * Read public stocks directly from Supabase as an edge fallback when FastAPI is offline.
 */
export async function fetchStocksFromSupabase(): Promise<StockRecord[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('stocks')
    .select('*')
    .order('confluence_score', { ascending: false, nullsFirst: false });
  if (error) {
    throw error;
  }
  return (data ?? []) as StockRecord[];
}
