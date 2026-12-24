# AlphaDesk — End-to-End Engineering & Launch Readiness Report

**Brand:** AlphaDesk (operated by MukiSoft Technology)  
**Production Domain:** `https://alpha.mukisoft.tech`  
**Audit Date:** December 25, 2026  
**Stack:** FastAPI + Python 3.12 + XGBoost/Calibrated Ensemble + Groq AI + Supabase (PostgreSQL, Auth, Realtime, RLS) + React 18 + Vite + TypeScript + Tailwind CSS + Recharts + Paddle Billing v2

---

## 1. Executive Summary & Launch Readiness Score

### **Overall Launch Readiness Score: 86 / 100**

AlphaDesk is **functionally complete, visually institutional, and end-to-end verified** across its core SaaS loop: live 50-stock quantitative universe synced to Supabase, real-time Screener with Supabase Realtime updates, dynamic SEO `/stock/:ticker` terminal, live Groq AI tactical verdicts, retina `PNG`/`PDF` QR tearsheet exports, Supabase Auth with daily free quota enforcement, a 4-tab Super Admin Console, Paddle Billing v2 checkout/webhook wiring, and required compliance pages.

The remaining **14 points** before a public marketing launch are **operational and ML-edge items**, not broken code:
- **-5 pts (Security Hygiene):** Keys shared during development (`GROQ_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_PADDLE_CLIENT_TOKEN`) should be rotated before public launch, and `ADMIN_API_KEY` + `PADDLE_WEBHOOK_SECRET` must be set in production.
- **-5 pts (ML Model Upgrade):** Live serialized artifact is currently **v1.0.0** (`AUC 0.6381`, `atr_pct_14` accounts for `31.7%` of gain importance). The upgraded **v2.0.0** 29-feature SPY/QQQ regime-aware calibrated ensemble script is built and syntax-verified, but still needs to be executed and synced.
- **-4 pts (Production Infra & Paddle Live Approval):** Deploy frontend (Vercel/Cloudflare Pages) & backend (Render/Railway/Fly.io), point `alpha.mukisoft.tech`, configure Paddle webhook destination, and complete Paddle domain review.

---

## 2. Feature-by-Feature Audit Status

| Module | Status | Notes / Verification |
|---|---|---|
| **Monorepo Structure** (`/backend`, `/frontend`, `/supabase`) | **Working** | Clean separation, `.gitignore` protects all `.env` files and `*.pkl` artifacts. |
| **Supabase Schema v1 & v2** (`schema.sql`, `schema_v2.sql`) | **Working** | Verified live via `service_role`: `profiles`, `stocks`, `watchlists`, `price_alerts`, `model_runs`, `coupons`, `platform_settings` all live with RLS and triggers. |
| **Top 50 US Stock Sync** (`sync_to_supabase.py`) | **Working** | Scored **50/50 stocks (0 errors)**, upserted both batches (`HTTP/2 201`) to `public.stocks`, and logged summary row to `public.model_runs`. |
| **Live Screener & Realtime Hub** (`/`) | **Working** | Fetches `GET /api/stocks` (`source: "supabase"`, `count: 50`) with direct Supabase fallback and live `postgres_changes` row patching. |
| **Programmatic SEO Terminal** (`/stock/:ticker`) | **Working** | Dynamic `<Helmet>` title/OG/canonical, Recharts `ComposedChart` (`1M`/`3M`/`6M`/`1Y`/`2Y`), S2–R2 visual ladder, 20-indicator matrix, position calculator. |
| **Save to Watchlist** (`POST /api/watchlist/toggle`) | **Working** | Auto-upserts missing tickers into `public.stocks` via `service_role` before inserting into `public.watchlists` — eliminates FK errors for any US ticker. |
| **Groq AI Verdict Card** (`POST /api/stock/{ticker}/ai-brief`) | **Working** | Verified live against Groq API. Initial `llama-3.3-70b-versatile` returned `404` on this account; switched primary to **`qwen/qwen3.8-27b`** with automatic fallback to `openai/gpt-oss-20b` / `openai/gpt-oss-120b` and deterministic fallback if offline. |
| **Actionable PNG/PDF Tearsheet** (`ShareableReportCard`) | **Working** | `1200×760` retina `2x` export via `html2canvas` & `jsPDF` with bold top-right Verdict badge, Tactical Action Zone (`Entry`, `Stop S1`, `Target R1`, `Target R2`), Confluence ring, Top 8 indicators, Groq headline, watermark, and scannable QR code. |
| **Supabase Auth & Password Toggles** (`/login`) | **Working** | Sign In, Sign Up, Magic Link, Password Reset, `Eye`/`EyeOff` password toggles, permanent `super_admin` promotion for `mukituislamnishat@gmail.com` (`lifetime_super_admin`). |
| **Daily Free Quota** (3 unique tickers/day) | **Working** | Reads `free_daily_analysis_limit` from `platform_settings`, syncs via `POST /api/quota/consume` with `localStorage` fallback. Pro/Admin/Super Admin unlimited. |
| **User Dashboard & Price Alerts** (`/dashboard`) | **Working** | Saved watchlist table joined with `stocks`, Realtime price alert creation/toggle/delete. |
| **4-Tab Super Admin Console** (`/admin`) | **Working** | Verified live `200 OK` on `GET /api/admin/users` (2 profiles), `/api/admin/coupons` (0 rows), `/api/admin/settings` (4 seeded rows). Full CRUD for Users, Pro/Trial Expiry, Roles, Suspend, Delete, Coupons, Settings, and Model Runs. |
| **Paddle Checkout** (`/pricing`) | **Needs Config** | `@paddle/paddle-js` wired with `VITE_PADDLE_PRICE_ID` and `VITE_PADDLE_CLIENT_TOKEN` set locally; requires live Paddle domain approval & production deploy. |
| **Paddle Webhook** (`POST /api/webhooks/paddle`) | **Needs Config** | Code finalized for HMAC-SHA256 verification and `subscription.*` / `transaction.completed` handling; **`PADDLE_WEBHOOK_SECRET` is currently empty** in `backend/.env`. |
| **Compliance Pages** (`/terms`, `/privacy`, `/refund`) | **Working** | Clean institutional pages naming **MukiSoft Technology**, `alpha.mukisoft.tech`, `support@mukisoft.tech`, **14-day refund policy**, and non-financial-advice disclaimer. |
| **SEO (`robots.txt` & `sitemap.xml`)** | **Working** | `robots.txt` disallows `/admin` & `/dashboard`. `generate-sitemap.mjs` generated **55 URLs** (`/`, `/pricing`, legal pages, and all 50 `/stock/{TICKER}` pages). |
| **Admin API Auth Enforcement** | **Needs Config** | `ADMIN_API_KEY` is currently empty in `backend/.env`. Admin endpoints are reachable without `X-Admin-Key` in local dev until populated. |
| **Background Retrain Worker** (`POST /api/ml/retrain`) | **Pending/Manual** | Currently a `202 Accepted` skeleton endpoint; wire to a worker/cron (GitHub Actions / Render Cron / Cloud Run Job) for scheduled retraining. |

---

## 3. Honest Machine Learning Model Evaluation

### Currently Deployed Artifact (`backend/ml/models/alphadesk_xgb.pkl`)
- **Model:** `AlphaDesk-XGBoost-Breakout` **v1.0.0** (20 single-stock technical features)
- **Target:** `1` if `max(Close[t+1..t+5]) / Close[t] - 1 >= 3.0%` else `0`
- **Dataset:** 5 years daily OHLCV, 50 liquid US stocks, **52,550 clean rows** (`43,750` out-of-fold validation rows)
- **Validation Strategy:** Strict chronological `TimeSeriesSplit` (5 folds, 5-trading-day embargo/purge between train and validation windows — zero cross-sectional or forward-window leakage).

| Metric | Value | Context |
|---|---|---|
| **ROC-AUC** | **`0.6381`** | Meaningful ranking signal across liquid US equities (random = `0.5000`). |
| **Accuracy @ 0.50** | **`66.93%`** | Slightly below naive majority-class baseline (`67.13%` predicting all `0`s). |
| **Precision @ 0.50** | **`49.41%`** | Significantly lifts over the **32.87%** positive base rate (**1.50× lift**). |
| **Recall @ 0.50** | **`25.64%`** | Conservative — misses ~74% of breakouts at threshold `0.50`. |
| **F1 Score @ 0.50** | **`0.3376`** | Reflects precision-tilted class imbalance (`32.87%` positive). |

**Per-Fold ROC-AUC Stability:** Fold 1 `0.6386` · Fold 2 `0.6354` · Fold 3 `0.6571` · Fold 4 `0.6203` · Fold 5 `0.6238` (consistent, low variance across bull/choppy regimes).

### Critical Honest Weakness Found in v1.0.0
1. **Volatility Dominance:** `atr_pct_14` accounts for **`31.65%`** of feature importance (plus `bb_width` at `7.77%`). Consequently, the v1.0 model effectively acts largely as a *volatility detector*: high-beta names (`MU` `61.8%`, `INTC` `55.1%`) get high probabilities while strong low-beta uptrends (`AAPL` Score `86` / ML `21.5%`, `COST` Score `89` / ML `14.4%`) get penalized.
2. **Missing Macro Context:** v1.0 has zero awareness of whether `SPY` or `QQQ` is in a risk-on or risk-off regime.
3. **Threshold Calibration:** Raw `0.50` threshold is arbitrary for a `32.87%` base-rate target.

### Concrete Path to Higher Precision / Edge
1. **Run the already-built v2.0.0 pipeline** ([train_model.py](backend/ml/train_model.py) + [ensemble.py](backend/ml/ensemble.py)):
   - Adds 4 SPY/QQQ macro regime features (`spy_above_sma200`, `spy_rsi_14`, `qqq_roc_5d`, `relative_strength_vs_spy_20d`) and 5 multi-day lag/momentum features (`roc_1d`, `roc_3d`, `roc_5d`, `roc_10d`, `dist_high_20d`).
   - Combines `XGBoost` + `HistGradientBoostingClassifier` (+ `LightGBM` if installed) with chronological Platt calibration.
   - Prints a **Before vs. After** comparison and selects a **high-confidence precision threshold** (`>= 0.58` / top-decile).
2. **Volatility-Adjusted Target (Next Iteration):** Instead of raw `+3%` (which favors high-ATR stocks), consider predicting `forward_5d_return / ATR_14 >= 1.5` (a volatility-normalized breakout!) so low-beta leaders like `AAPL`/`MSFT`/`COST` are judged fairly.
3. **Add Event/Fundamental Features:** Earnings proximity (`days_to_earnings`), sector-relative momentum, and VIX level typically add meaningful orthogonal lift beyond pure OHLCV.

---

## 4. Security & Deployment Checklist

- [ ] **Rotate API Keys & Secrets Before Public Launch:** Rotate `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, and any keys shared outside secret managers. Ensure `backend/.env` and `frontend/.env` are never committed (`git status`).
- [ ] **Set `ADMIN_API_KEY`** in `backend/.env` (and production backend host) — generate a strong 32+ byte random string.
- [ ] **Add `service_role` JWT verification** on `/api/admin/*` endpoints as defense-in-depth alongside `X-Admin-Key` (so authenticated non-admin browsers cannot hit admin routes even if `ADMIN_API_KEY` were misconfigured).
- [ ] **Configure `PADDLE_WEBHOOK_SECRET`** in production backend env and point Paddle webhook destination to `https://<api-domain>/api/webhooks/paddle` subscribed to:
  - `subscription.activated`, `subscription.created`, `subscription.updated`, `subscription.resumed`, `subscription.canceled`, `subscription.paused`, `subscription.past_due`, `transaction.completed`.
- [ ] **Set Frontend Production Env Vars** (Vercel / Cloudflare Pages):
  - `VITE_API_URL` → production FastAPI HTTPS URL
  - `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
  - `VITE_APP_NAME=AlphaDesk`, `VITE_APP_DOMAIN=alpha.mukisoft.tech`, `VITE_APP_URL=https://alpha.mukisoft.tech`
  - `VITE_PADDLE_PRICE_ID=pri_01man6jdss2s9wa48nrj1b6ja9`, `VITE_PADDLE_CLIENT_TOKEN=<live_token>`, `VITE_PADDLE_ENV=production`
- [ ] **Set Backend Production Env Vars** (Render / Railway / Fly.io):
  - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - `ADMIN_API_KEY`, `PADDLE_WEBHOOK_SECRET`
  - `GROQ_API_KEY`, `GROQ_MODEL=qwen/qwen3.8-27b`
  - `ALLOWED_ORIGINS=https://alpha.mukisoft.tech`
- [ ] **Update `VITE_APP_URL` & Regenerate Sitemap** if domain changes (`npm --prefix frontend run sitemap`).
- [ ] **Add Rate Limiting** (e.g., `slowapi` or Cloudflare WAF rules) on `POST /api/stock/{ticker}/ai-brief` to protect Groq token quotas.
- [ ] **Code-Splitting (Performance):** Current Vite bundle (`dist/assets/index-*.js`) is ~1.69 MB minified (474 kB gzip) due to eager imports of `recharts`, `html2canvas`, and `jspdf`. Wrap heavy pages in `React.lazy()` to cut initial `/` load size substantially.
- [ ] **Fix Deprecation Warning:** Migrate `yf.Ticker(...).fast_info` to `info` or suppress warning before future `yfinance` upgrades.

---

## 5. Verification Commands Executed During Audit

| Check | Result |
|---|---|
| `python3.12 -m py_compile backend/main.py backend/ml/*.py` | **PASS** (0 errors) |
| `npm --prefix frontend run build` (`tsc -b && vite build`) | **PASS** (`3.08s`, 0 TypeScript errors) |
| `.venv/bin/python -m backend.ml.sync_to_supabase` | **PASS** (`50/50` stocks synced, `0` errors, `model_runs` logged) |
| `GET /api/health` | **PASS** (`200 OK`, model loaded, Supabase admin & Groq configured) |
| `GET /api/stocks` | **PASS** (`200 OK`, `source: "supabase"`, `count: 50`) |
| `GET /api/settings` | **PASS** (`200 OK`, 4 defaults loaded) |
| `GET /api/admin/users`, `/coupons`, `/settings` | **PASS** (`200 OK`, live Supabase queries) |
| `POST /api/stock/NVDA/ai-brief?refresh=true` | **PASS** (`200 OK`, live Groq `qwen/qwen3.8-27b` structured JSON verdict) |
| `node frontend/scripts/generate-sitemap.mjs` | **PASS** (`55` URLs written to `frontend/public/sitemap.xml`) |

---

## 6. Exact Next Steps to Launch `alpha.mukisoft.tech`

1. **Upgrade ML artifact to v2.0.0** and resync:
   ```bash
   source .venv/bin/activate
   python -m backend.ml.train_model --log-run
   python -m backend.ml.sync_to_supabase
   ```
2. **Deploy Backend** (FastAPI on Render/Railway/Fly.io) with `uvicorn backend.main:app --host 0.0.0.0 --port $PORT`, setting all env vars including `ADMIN_API_KEY` and `PADDLE_WEBHOOK_SECRET`.
3. **Deploy Frontend** (Vite static build on Vercel/Cloudflare Pages) pointing `VITE_API_URL` to the deployed backend and custom domain to `alpha.mukisoft.tech`.
4. **Submit Domain & Legal Pages to Paddle** (`/terms`, `/privacy`, `/refund`, `/pricing`) and configure the live webhook URL `https://<api-domain>/api/webhooks/paddle`.
5. **Automate Daily Sync:** Schedule `python -m backend.ml.sync_to_supabase` daily after US market close (e.g., 5:00 PM ET via GitHub Actions or Render Cron Job) so Screener scores and Supabase Realtime stay fresh automatically.
6. **Rotate all keys** pasted during development before making any repository public.
