import { useEffect, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import { ScrollToTop } from './components/ScrollToTop';
import { AuthProvider } from './context/AuthContext';
import { UNIVERSE_FALLBACK_STOCKS, UNIVERSE_SECTORS } from './data/universeFallback';
import { getHealth, getStocks } from './lib/api';
import { fetchStocksFromSupabase, subscribeToStocks } from './lib/supabase';
import { AdminPage } from './pages/AdminPage';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';
import { PrivacyPage, RefundPage, TermsPage } from './pages/LegalPages';
import { LoginPage } from './pages/LoginPage';
import { PlaceholderPage } from './pages/PlaceholderPage';
import { PricingPage } from './pages/PricingPage';
import { StockDetailPage } from './pages/StockDetailPage';
import type { HealthResponse, StockRecord } from './types/stock';

function AppShell() {
  const [stocks, setStocks] = useState<StockRecord[]>(UNIVERSE_FALLBACK_STOCKS);
  const [sectors, setSectors] = useState<string[]>(UNIVERSE_SECTORS);
  const [source, setSource] = useState<string>('universe_fallback');
  const [loading, setLoading] = useState<boolean>(true);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<string>('CONNECTING');
  const [recentlyUpdated, setRecentlyUpdated] = useState<Set<string>>(new Set());

  useEffect(() => {
    const controller = new AbortController();

    async function loadInitialData() {
      setLoading(true);

      // 1. Fetch health metadata non-blockingly
      getHealth(controller.signal)
        .then((res) => setHealth(res))
        .catch(() => setHealth(null));

      // 2. Primary fetch via FastAPI /api/stocks, fallback to direct Supabase read
      try {
        const res = await getStocks({ limit: 100 }, controller.signal);
        if (res.data && res.data.length > 0) {
          setStocks(res.data);
          setSource(res.source);
          if (res.sectors?.length) setSectors(res.sectors);
        }
      } catch {
        try {
          const direct = await fetchStocksFromSupabase();
          if (direct.length > 0) {
            setStocks(direct);
            setSource('supabase');
            setSectors(Array.from(new Set(direct.map((s) => s.sector))).sort());
          }
        } catch {
          // Retain static universe metadata so UX remains fast & clean
          setSource('universe_fallback');
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadInitialData();

    // 3. Subscribe to Supabase Realtime updates on public.stocks
    const unsubscribe = subscribeToStocks({
      onStatusChange: (status) => setRealtimeStatus(status),
      onUpsert: (incoming) => {
        setSource('supabase');
        setStocks((prev) => {
          const idx = prev.findIndex((s) => s.ticker === incoming.ticker);
          if (idx === -1) return [...prev, incoming];
          const next = [...prev];
          next[idx] = { ...next[idx], ...incoming };
          return next;
        });
        setRecentlyUpdated((prev) => {
          const next = new Set(prev);
          next.add(incoming.ticker);
          return next;
        });
        window.setTimeout(() => {
          setRecentlyUpdated((prev) => {
            const next = new Set(prev);
            next.delete(incoming.ticker);
            return next;
          });
        }, 1700);
      },
      onDelete: (ticker) => {
        setStocks((prev) => prev.filter((s) => s.ticker !== ticker));
      },
    });

    return () => {
      controller.abort();
      unsubscribe();
    };
  }, []);

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-canvas text-ink">
      <Navbar stocks={stocks} />

      <main className="flex-1">
        <Routes>
          <Route
            path="/"
            element={
              <HomePage
                stocks={stocks}
                sectors={sectors}
                loading={loading}
                source={source}
                health={health}
                realtimeStatus={realtimeStatus}
                recentlyUpdated={recentlyUpdated}
              />
            }
          />
          <Route
            path="/stock/:ticker"
            element={<StockDetailPage health={health} />}
          />
          <Route path="/pricing" element={<PricingPage />} />
          <Route
            path="/dashboard"
            element={<DashboardPage stocks={stocks} />}
          />
          <Route
            path="/admin"
            element={<AdminPage health={health} />}
          />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/refund" element={<RefundPage />} />
          <Route
            path="*"
            element={
              <PlaceholderPage
                badge="404"
                title="Page Not Found"
                description="The requested AlphaDesk route could not be found. Return to the live US equity screener to explore analyzed tickers."
              />
            }
          />
        </Routes>
      </main>

      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <HelmetProvider>
      <AuthProvider>
        <BrowserRouter>
          <ScrollToTop />
          <AppShell />
        </BrowserRouter>
      </AuthProvider>
    </HelmetProvider>
  );
}
