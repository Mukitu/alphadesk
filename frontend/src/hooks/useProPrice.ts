import { useEffect, useState } from 'react';
import { getPublicSettings } from '../lib/api';
import { supabase } from '../lib/supabase';

const PRO_PRICE_CACHE_KEY = 'alphadesk_pro_price';
const PRO_PRICE_ID_CACHE_KEY = 'alphadesk_paddle_price_id';
const ENV_PADDLE_PRICE_ID =
  import.meta.env.VITE_PADDLE_PRICE_ID || 'pri_01man6jdss2s9wa48nrj1b6ja9';

function readCachedPrice(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PRO_PRICE_CACHE_KEY);
    if (!raw) return null;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function readCachedPriceId(): string {
  if (typeof window === 'undefined') return ENV_PADDLE_PRICE_ID;
  try {
    const raw = window.localStorage.getItem(PRO_PRICE_ID_CACHE_KEY)?.trim();
    return raw || ENV_PADDLE_PRICE_ID;
  } catch {
    return ENV_PADDLE_PRICE_ID;
  }
}

function writeCachedPrice(price: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRO_PRICE_CACHE_KEY, String(price));
  } catch {
    // ignore storage errors
  }
}

function writeCachedPriceId(priceId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRO_PRICE_ID_CACHE_KEY, priceId);
  } catch {
    // ignore storage errors
  }
}

export function formatProPrice(price: number): string {
  return price % 1 === 0 ? price.toFixed(0) : price.toFixed(2);
}

interface SharedPriceState {
  proPrice: number | null;
  activePriceId: string;
  fetched: boolean;
}

const state: SharedPriceState = {
  proPrice: readCachedPrice(),
  activePriceId: readCachedPriceId(),
  fetched: false,
};

let inflightFetch: Promise<void> | null = null;
const listeners = new Set<(next: SharedPriceState) => void>();

function notify(): void {
  const snapshot: SharedPriceState = { ...state };
  listeners.forEach((fn) => fn(snapshot));
}

function applyPrice(raw: unknown): boolean {
  const parsed = parseFloat(String(raw ?? ''));
  if (Number.isFinite(parsed) && parsed > 0) {
    state.proPrice = parsed;
    writeCachedPrice(parsed);
    return true;
  }
  return false;
}

function applyPriceId(raw: unknown): void {
  const cleaned = String(raw ?? '').trim();
  if (cleaned) {
    state.activePriceId = cleaned;
    writeCachedPriceId(cleaned);
  }
}

async function loadFromSupabaseFallback(): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { data, error } = await supabase
      .from('platform_settings')
      .select('key,value')
      .in('key', ['pro_monthly_price', 'paddle_price_id']);
    if (error || !data) return false;
    let foundPrice = false;
    for (const row of data) {
      if (row.key === 'pro_monthly_price') {
        if (applyPrice(row.value)) foundPrice = true;
      } else if (row.key === 'paddle_price_id') {
        applyPriceId(row.value);
      }
    }
    return foundPrice;
  } catch {
    return false;
  }
}

function ensureSettingsFetched(): void {
  if (state.fetched || inflightFetch) return;
  inflightFetch = (async () => {
    let foundPrice = false;
    try {
      const settings = await getPublicSettings();
      foundPrice = applyPrice(settings.pro_monthly_price);
      if (settings.paddle_price_id) {
        applyPriceId(settings.paddle_price_id);
      }
    } catch {
      foundPrice = false;
    }

    if (!foundPrice) {
      foundPrice = await loadFromSupabaseFallback();
    }

    // Only mark fetched and stop skeleton after live sources settle
    state.fetched = true;
    inflightFetch = null;
    notify();
  })();
}

export function setCachedProPrice(price: number, priceId?: string): void {
  if (Number.isFinite(price) && price > 0) {
    state.proPrice = price;
    writeCachedPrice(price);
  }
  if (priceId && priceId.trim()) {
    applyPriceId(priceId);
  }
  state.fetched = true;
  notify();
}

export function useProPrice() {
  const [snapshot, setSnapshot] = useState<SharedPriceState>(() => ({ ...state }));

  useEffect(() => {
    listeners.add(setSnapshot);
    ensureSettingsFetched();
    // Sync in case module cache updated before effect subscribed
    setSnapshot({ ...state });
    return () => {
      listeners.delete(setSnapshot);
    };
  }, []);

  const priceLabel = snapshot.proPrice !== null ? formatProPrice(snapshot.proPrice) : null;

  return {
    proPrice: snapshot.proPrice,
    priceLabel,
    activePriceId: snapshot.activePriceId || ENV_PADDLE_PRICE_ID,
    loading: snapshot.proPrice === null && !snapshot.fetched,
  };
}
